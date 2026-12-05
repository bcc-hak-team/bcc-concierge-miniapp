"""HTTP API AI-консьержа BCC."""

from __future__ import annotations

import logging
import secrets
import time
import io
import wave
from collections import defaultdict, deque
from datetime import datetime
from typing import Any, Callable, Iterator

from fastapi import Depends, FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import delete, text
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import chat as chat_mod
from . import drafts, rules
from . import moments as moments_mod
from . import evals as evals_mod
from . import risk as risk_mod
from . import admin as admin_mod
from .bank import Bank, ToolError
from .config import Settings
from .db import Account, Base, Bill, Booking, ChatMessage, ChatSession, Contact, Draft, Loan, Moment, Order, RiskCase, Transaction, make_engine, make_sessionmaker
from .llm import LLM, Transport
from .seed import ensure_persona, load_seed, persona
from .tools import TOOL_NAMES, run_tool

log = logging.getLogger("concierge")
MAX_BODY = 64 * 1024
MAX_AUDIO = 12 * 1024 * 1024


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


# ── схемы запросов ──
class SetupIn(BaseModel):
    persona: str = Field(min_length=1, max_length=32)
    session_id: str | None = Field(default=None, max_length=64)
    lang: str | None = Field(default=None, pattern="^(ru|kk)$")


class SessionIn(BaseModel):
    session_id: str = Field(min_length=1, max_length=64)


class ChatIn(SessionIn):
    message: str = Field(min_length=1, max_length=2000)
    lang: str | None = Field(default=None, pattern="^(ru|kk)$")
    moment_id: str | None = Field(default=None, max_length=32)


class ActionIn(SessionIn):
    action_id: str = Field(min_length=1, max_length=32)
    period: str | None = None
    option_id: str | None = Field(default=None, max_length=64)
    passengers: int = Field(default=1, ge=1, le=6)
    label: str | None = Field(default=None, max_length=120)


class ReceiptIn(BaseModel):
    from_: str = Field(alias="from", min_length=2, max_length=8)
    to: str = Field(min_length=2, max_length=8)
    city: str = Field(min_length=1, max_length=40)
    country: str = Field(min_length=2, max_length=2)
    passengers: int = Field(ge=1, le=9)
    arrival: str | None = Field(default=None, max_length=5)

    def as_dict(self) -> dict[str, Any]:
        d = {"from": self.from_, "to": self.to, "city": self.city, "country": self.country, "passengers": self.passengers}
        if self.arrival:
            d["arrival"] = self.arrival
        return d


class PrefsIn(BaseModel):
    consent: bool = True
    hints_on: bool = True
    categories_off: list[str] = Field(default_factory=list, max_length=4)
    hidden: list[str] = Field(default_factory=list, max_length=50)
    weekly_limit: int = Field(default=0, ge=0, le=50)
    shown_this_week: int = Field(default=0, ge=0, le=1000)


class RiskIn(SessionIn):
    recipient: str = Field(min_length=1, max_length=80)
    channel: str = Field(default="", max_length=80)
    amount: int = Field(gt=0, le=1_000_000_000)
    usual: int = Field(default=0, ge=0)
    new_recipient: bool = False
    call_min: int = Field(default=0, ge=0, le=600)
    note: str = Field(default="", max_length=200)
    new_device: bool = False
    who: str = Field(default="self", pattern="^(self|mom)$")


class RiskAnswerIn(SessionIn):
    answer: str = Field(pattern="^(me|not_me)$")


class MomentIn(SessionIn):
    """Событие (G-01): сырые данные операции и доступные источники. Готового решения нет — его принимает детектор."""
    op_id: str = Field(min_length=1, max_length=64)
    merchant: str | None = Field(default=None, max_length=80)
    mcc: str | None = Field(default=None, pattern=r"^\d{4}$")
    amount: int | None = Field(default=None, gt=0, le=50_000_000)
    currency: str = Field(default="KZT", pattern="^KZT$")
    receipt: ReceiptIn | None = None
    expected_income: int | None = Field(default=None, ge=0, le=1_000_000_000)
    prefs: PrefsIn = Field(default_factory=PrefsIn)


class RefineIn(SessionIn):
    text: str = Field(min_length=1, max_length=300)
    version: int | None = None


class SelectIn(SessionIn):
    selected: list[str] = Field(max_length=10)
    version: int | None = None


class ExpectedIn(SessionIn):
    amount: int = Field(ge=0, le=1_000_000_000)


class VersionIn(SessionIn):
    version: int


class ToolIn(SessionIn):
    args: dict[str, Any] = Field(default_factory=dict)


class ConfirmIn(SessionIn):
    ack_risk: bool = False


def create_app(settings: Settings | None = None, llm_transport: Transport | None = None, clock: Callable[[], datetime] | None = None) -> FastAPI:
    settings = settings or Settings()
    engine = make_engine(settings.database_url)
    Base.metadata.create_all(engine)
    SessionLocal = make_sessionmaker(engine)
    seed = load_seed(settings.seed_path)
    llm = LLM(settings, llm_transport)
    now: Callable[[], datetime] = clock or datetime.now
    hits: dict[str, deque] = defaultdict(deque)

    app = FastAPI(title="BCC Concierge API", version="1.0.0")
    app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings.cors_origins.split(",")], allow_methods=["*"], allow_headers=["*"])

    @app.middleware("http")
    async def guard(request: Request, call_next):
        length = request.headers.get("content-length")
        limit = MAX_AUDIO if request.url.path == "/transcribe" else MAX_BODY
        if length and length.isdigit() and int(length) > limit:
            return JSONResponse({"ok": False, "error": {"code": "too_large", "message": "Файл записи должен быть меньше 12 МБ" if limit == MAX_AUDIO else "Тело запроса больше 64 КБ"}}, status_code=413)
        if request.method == "OPTIONS":
            # Предзапрос браузерного движка симулятора: CORS + доступ к локальной сети (Chrome Private Network Access).
            resp = await call_next(request)
            if request.headers.get("access-control-request-private-network"):
                resp.headers["Access-Control-Allow-Private-Network"] = "true"
            return resp
        if settings.api_token and request.url.path not in ("/health", "/docs", "/openapi.json") and not request.url.path.startswith("/admin/"):
            auth = request.headers.get("authorization", "")
            if not secrets.compare_digest(auth, "Bearer " + settings.api_token):
                return JSONResponse({"ok": False, "error": {"code": "unauthorized", "message": "Нужен Authorization: Bearer"}}, status_code=401)
        return await call_next(request)

    @app.exception_handler(ApiError)
    async def _api_error(_r: Request, e: ApiError):
        return JSONResponse({"ok": False, "error": {"code": e.code, "message": e.message}}, status_code=e.status)

    @app.exception_handler(ToolError)
    async def _tool_error(_r: Request, e: ToolError):
        status = 404 if e.code == "not_found" else 409 if e.code in ("not_pending", "expired", "already_confirmed", "insufficient_funds", "risk_ack_required", "over_debt", "stale_version", "not_editable", "not_held") else 422
        return JSONResponse({"ok": False, "error": {"code": e.code, "message": e.message}}, status_code=status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_r: Request, e: RequestValidationError):
        first = e.errors()[0] if e.errors() else {}
        where = ".".join(str(x) for x in first.get("loc", []) if x != "body")
        return JSONResponse({"ok": False, "error": {"code": "bad_request", "message": (where + ": " if where else "") + str(first.get("msg", "Некорректный запрос"))}}, status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_r: Request, e: StarletteHTTPException):
        return JSONResponse({"ok": False, "error": {"code": "not_found" if e.status_code == 404 else "http_" + str(e.status_code), "message": str(e.detail)}}, status_code=e.status_code)

    @app.exception_handler(admin_mod.AdminDenied)
    async def _admin_denied(_r: Request, e: admin_mod.AdminDenied):
        return JSONResponse({"ok": False, "error": {"code": e.code, "message": e.message}}, status_code=e.status)

    @app.exception_handler(Exception)
    async def _unexpected(_r: Request, e: Exception):
        log.exception("unhandled")
        return JSONResponse({"ok": False, "error": {"code": "internal", "message": "Внутренняя ошибка"}}, status_code=500)

    def db_dep() -> Iterator[Session]:
        db = SessionLocal()
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def load(db: Session, session_id: str) -> tuple[ChatSession, Bank]:
        sess = db.get(ChatSession, session_id)
        if sess is None:
            raise ApiError(404, "unknown_session", "Сессия не найдена — вызовите POST /setup")
        t = now()
        ensure_persona(db, seed, sess.id, sess.persona_id, t)
        return sess, Bank(db, sess.id, persona(seed, sess.persona_id), t)

    def menu(bank: Bank, lang: str) -> dict[str, Any]:
        return {"tiles": rules.tiles(bank, lang), "starters": rules.starters(bank, lang), "all_questions": rules.all_questions(bank, lang)}

    def profile(p: dict[str, Any]) -> dict[str, Any]:
        return {"id": p["id"], "mode": p["mode"], "name": p["name"], "role": p["role"], "initials": p["initials"]}

    def rate_limit(key: str) -> None:
        window = 60.0
        q = hits[key]
        t = time.monotonic()
        while q and t - q[0] > window:
            q.popleft()
        if len(q) >= settings.chat_rate_per_min:
            raise ApiError(429, "rate_limited", "Слишком много сообщений — подождите минуту")
        q.append(t)

    # ── роуты ──
    @app.get("/health")
    def health() -> dict[str, Any]:
        db_ok = True
        try:
            with engine.connect() as c:
                c.execute(text("select 1"))
        except Exception:  # noqa: BLE001
            db_ok = False
        return {"ok": db_ok, "model": settings.llm_model, "chat": True, "menu": True, "setup": True, "llm": llm.enabled, "db": db_ok, "tools": TOOL_NAMES}

    @app.get("/profiles")
    def profiles() -> dict[str, Any]:
        return {"ok": True, "profiles": [profile(p) for p in seed["personas"]]}

    @app.post("/setup")
    def setup(body: SetupIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        p = persona(seed, body.persona)
        if p is None:
            raise ApiError(404, "unknown_persona", "Нет профиля «" + body.persona + "». Есть: " + ", ".join(x["id"] for x in seed["personas"]))
        t = now()
        sess = db.get(ChatSession, body.session_id) if body.session_id else None
        if sess is None:
            sess = ChatSession(id=body.session_id or "s_" + secrets.token_hex(8), persona_id=p["id"], lang=body.lang or "ru", ctx={}, created_at=t, updated_at=t)
            db.add(sess)
            db.flush()
        elif sess.persona_id != p["id"]:
            # Смена профиля: прежняя тема и история разговора больше не относятся к делу.
            sess.persona_id = p["id"]
            sess.ctx = {}
            chat_mod.clear_history(db, sess.id)
        if body.lang:
            sess.lang = body.lang
        sess.updated_at = t
        ensure_persona(db, seed, sess.id, p["id"], t)
        bank = Bank(db, sess.id, p, t)
        return {"ok": True, "session_id": sess.id, "lang": sess.lang, "profile": profile(p), "menu": menu(bank, sess.lang)}

    @app.get("/menu")
    def get_menu(session_id: str, db: Session = Depends(db_dep)) -> dict[str, Any]:
        sess, bank = load(db, session_id)
        return {"ok": True, "profile": profile(bank.persona), "menu": menu(bank, sess.lang)}

    @app.post("/chat")
    def post_chat(body: ChatIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        rate_limit("chat:" + body.session_id)
        sess, bank = load(db, body.session_id)
        lang = body.lang or sess.lang
        moment = None
        if body.moment_id:
            m = db.get(Moment, body.moment_id)
            # Чужой или устаревший момент (другая персона после смены режима) — обычный чат.
            if m is not None and m.session_id == sess.id and m.persona_id == bank.persona_id:
                moment = m
        out = chat_mod.chat(db, llm, sess, bank, body.message.strip(), lang, settings.llm_timeout_s, moment)
        return {"ok": True, "session_id": sess.id, **out}

    @app.post("/transcribe")
    async def transcribe(file: UploadFile = File(...), lang: str = Form("ru")) -> dict[str, Any]:
        if lang not in ("ru", "kk"):
            raise ApiError(400, "bad_language", "Поддерживаются русский и казахский языки")
        audio = await file.read(MAX_AUDIO + 1)
        if not audio:
            raise ApiError(400, "empty_audio", "Запись пустая")
        if len(audio) > MAX_AUDIO:
            raise ApiError(413, "too_large", "Файл записи должен быть меньше 12 МБ")
        try:
            # RecorderManager mPaaS отдаёт raw PCM. Оборачиваем mono 16 kHz / 16-bit
            # в WAV — поддерживаемый формат Audio Transcriptions API.
            if audio[:4] != b"RIFF":
                # PCM — 16-bit; нечётный хвостовой байт не образует sample.
                audio = audio[:len(audio) - (len(audio) % 2)]
                if not audio:
                    raise ApiError(400, "empty_audio", "Запись слишком короткая")
                wav = io.BytesIO()
                with wave.open(wav, "wb") as writer:
                    writer.setnchannels(1)
                    writer.setsampwidth(2)
                    writer.setframerate(16000)
                    writer.writeframes(audio)
                audio = wav.getvalue()
            text = llm.transcribe(audio, "voice.wav", "audio/wav", lang, settings.llm_timeout_s)
        except Exception as e:
            log.warning("voice transcription failed: %s", type(e).__name__)
            raise ApiError(503, "transcription_unavailable", "Распознавание речи временно недоступно") from e
        return {"ok": True, "text": text}

    @app.post("/action")
    def post_action(body: ActionIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        sess, bank = load(db, body.session_id)
        if body.action_id != "pick" and body.action_id not in rules.ACTIONS:
            raise ApiError(422, "unknown_action", "Нет действия «" + body.action_id + "»")
        out = chat_mod.action(db, sess, bank, body.action_id, body.period, body.option_id, body.passengers, body.label)
        return {"ok": True, "session_id": sess.id, **out}

    @app.post("/tools/{name}")
    def post_tool(name: str, body: ToolIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        if name not in TOOL_NAMES:
            raise ApiError(404, "unknown_tool", "Нет инструмента «" + name + "»")
        _sess, bank = load(db, body.session_id)
        res = run_tool(bank, name, body.args)
        if not res.get("ok") and res.get("error"):
            raise ToolError(res["error"]["code"], res["error"]["message"])
        return res

    @app.get("/drafts/{draft_id}")
    def get_draft(draft_id: str, session_id: str, db: Session = Depends(db_dep)) -> dict[str, Any]:
        load(db, session_id)
        return {"ok": True, "draft": drafts.draft_view(drafts.get_draft(db, session_id, draft_id))}

    @app.post("/drafts/{draft_id}/confirm")
    def confirm_draft(draft_id: str, body: ConfirmIn, db: Session = Depends(db_dep)) -> Any:
        sess, _ = load(db, body.session_id)
        d = drafts.get_draft(db, sess.id, draft_id)
        bank = Bank(db, sess.id, persona(seed, d.persona_id), now())
        ensure_persona(db, seed, sess.id, d.persona_id, bank.now)
        try:
            return drafts.confirm(bank, d, body.ack_risk)
        except ToolError as e:
            # Статус черновика (failed/expired) сохраняем, деньги не двигались.
            db.commit()
            raise e

    @app.post("/drafts/{draft_id}/cancel")
    def cancel_draft(draft_id: str, body: SessionIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        load(db, body.session_id)
        return drafts.cancel(drafts.get_draft(db, body.session_id, draft_id))

    @app.get("/state")
    def state(session_id: str, limit: int = 10, db: Session = Depends(db_dep)) -> dict[str, Any]:
        sess, bank = load(db, session_id)
        return {"ok": True, "session_id": sess.id, "profile": profile(bank.persona), "ctx": sess.ctx,
                "accounts": [bank.account_view(a) for a in bank.accounts()], "transactions": [bank.tx_view(t) for t in bank.transactions()[:max(1, min(limit, 500))]],
                "pending_drafts": [drafts.draft_view(d) for d in drafts.pending_drafts(db, sess.id, bank.persona_id)]}

    # ── AI-момент после платежа (G-01…G-06, X-01) ──
    def moment_of(db: Session, session_id: str, moment_id: str):
        _sess, bank = load(db, session_id)
        mm = moments_mod.Moments(db, bank, llm)
        return mm, mm.get(moment_id)

    @app.post("/moments")
    def post_moment(body: MomentIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        _sess, bank = load(db, body.session_id)
        data = body.model_dump(exclude={"receipt", "prefs"})
        data["receipt"] = body.receipt.as_dict() if body.receipt else None
        data["prefs"] = body.prefs.model_dump()
        m, repeat = moments_mod.Moments(db, bank, llm).create(data)
        return {"ok": True, "repeat": repeat, "moment": moments_mod.view(m)}

    @app.get("/moments/last")
    def last_moment(session_id: str, db: Session = Depends(db_dep)) -> dict[str, Any]:
        _sess, bank = load(db, session_id)
        m = moments_mod.Moments(db, bank, llm).last()
        return {"ok": True, "moment": moments_mod.view(m) if m else None}

    @app.get("/moments/{moment_id}")
    def get_moment(moment_id: str, session_id: str, db: Session = Depends(db_dep)) -> dict[str, Any]:
        _mm, m = moment_of(db, session_id, moment_id)
        return {"ok": True, "moment": moments_mod.view(m)}

    @app.post("/moments/{moment_id}/refine")
    def refine_moment(moment_id: str, body: RefineIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        rate_limit("refine:" + body.session_id)
        mm, m = moment_of(db, body.session_id, moment_id)
        res = mm.refine(m, body.text, body.version)
        return {"ok": True, "refine": res, "moment": moments_mod.view(m)}

    @app.post("/moments/{moment_id}/select")
    def select_moment(moment_id: str, body: SelectIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        mm, m = moment_of(db, body.session_id, moment_id)
        mm.select(m, body.selected, body.version)
        return {"ok": True, "moment": moments_mod.view(m)}

    @app.post("/moments/{moment_id}/expected")
    def expected_moment(moment_id: str, body: ExpectedIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        mm, m = moment_of(db, body.session_id, moment_id)
        mm.expected(m, body.amount)
        return {"ok": True, "moment": moments_mod.view(m)}

    @app.post("/moments/{moment_id}/confirm")
    def confirm_moment(moment_id: str, body: VersionIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        mm, m = moment_of(db, body.session_id, moment_id)
        result, repeat = mm.confirm(m, body.version)
        return {"ok": True, "repeat": repeat, "result": result, "moment": moments_mod.view(m)}

    @app.post("/moments/{moment_id}/cancel")
    def cancel_moment(moment_id: str, body: SessionIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        mm, m = moment_of(db, body.session_id, moment_id)
        mm.cancel(m)
        return {"ok": True, "moment": moments_mod.view(m)}

    # ── S-05 риск-сервис, X-03 метрики, G-08 evals ──
    @app.post("/risk/check")
    def risk_check(body: RiskIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        _sess, bank = load(db, body.session_id)
        return {"ok": True, "case": risk_mod.view(risk_mod.check(bank, body.model_dump(exclude={"session_id"})))}

    @app.post("/risk/{case_id}/answer")
    def risk_answer(case_id: str, body: RiskAnswerIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        _sess, bank = load(db, body.session_id)
        c, repeat = risk_mod.answer(bank, case_id, body.answer)
        return {"ok": True, "repeat": repeat, "case": risk_mod.view(c)}

    @app.get("/metrics")
    def get_metrics(session_id: str, db: Session = Depends(db_dep)) -> dict[str, Any]:
        _sess, bank = load(db, session_id)
        return {"ok": True, "metrics": risk_mod.metrics(bank)}

    @app.get("/evals")
    def get_evals() -> dict[str, Any]:
        return {"ok": True, **evals_mod.run()}

    @app.post("/reset")
    def reset(body: SessionIn, db: Session = Depends(db_dep)) -> dict[str, Any]:
        sess = db.get(ChatSession, body.session_id)
        if sess is None:
            raise ApiError(404, "unknown_session", "Сессия не найдена")
        for model in (Account, Transaction, Loan, Bill, Contact, Draft, Booking, Order, ChatMessage, Moment, RiskCase):
            db.execute(delete(model).where(model.session_id == sess.id))
        sess.ctx = {}
        t = now()
        ensure_persona(db, seed, sess.id, sess.persona_id, t)
        return {"ok": True, "session_id": sess.id, "profile": profile(persona(seed, sess.persona_id)), "menu": menu(Bank(db, sess.id, persona(seed, sess.persona_id), t), sess.lang)}

    admin_mod.register(app, settings, db_dep, load)

    app.state.settings = settings
    app.state.engine = engine
    return app


app = None


def get_app() -> FastAPI:
    """Точка входа uvicorn: `uvicorn app.main:get_app --factory`."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    return create_app()
