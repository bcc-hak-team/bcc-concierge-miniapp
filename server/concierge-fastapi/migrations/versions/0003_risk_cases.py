"""risk_cases: симулятор риск-сервиса (S-05)

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa


revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'risk_cases',
        sa.Column('id', sa.String(length=40), nullable=False),
        sa.Column('session_id', sa.String(length=64), nullable=False),
        sa.Column('persona_id', sa.String(length=32), nullable=False),
        sa.Column('event', sa.JSON(), nullable=False),
        sa.Column('score', sa.Integer(), nullable=False),
        sa.Column('signals', sa.JSON(), nullable=False),
        sa.Column('status', sa.String(length=24), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['session_id'], ['sessions.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('ix_risk_cases_session_id', 'risk_cases', ['session_id'])


def downgrade() -> None:
    op.drop_index('ix_risk_cases_session_id', table_name='risk_cases')
    op.drop_table('risk_cases')
