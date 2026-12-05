PY ?= python3.12
VENV = .venv
BIN = $(VENV)/bin

$(BIN)/uvicorn: requirements.txt
	$(PY) -m venv $(VENV) || uv venv --python 3.12 $(VENV)
	$(BIN)/pip install -q -r requirements.txt || uv pip install --python $(BIN)/python -r requirements.txt
	touch $@

install: $(BIN)/uvicorn

dev: install
	$(BIN)/uvicorn app.main:get_app --factory --reload --port $${PORT:-8787}

test: install
	$(BIN)/python -m pytest -q

migrate: install
	$(BIN)/alembic upgrade head

.PHONY: install dev test migrate

evals: install
	$(BIN)/python -m app.evals

.PHONY: evals
