from sqlalchemy import Column, Integer, String, Text, DateTime
from datetime import datetime
from database import Base

class ChatSession(Base):
    __tablename__ = "chat_sessions"

    id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    # Aqui poderíamos guardar um sumário da sessão se a API do Google precisar
    
class Message(Base):
    __tablename__ = "messages"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(Integer, index=True)
    role = Column(String, index=True) # "user" ou "model"
    content = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow)


class ChatTurn(Base):
    __tablename__ = "chat_turns"

    request_id = Column(String, primary_key=True)
    session_id = Column(Integer, index=True, nullable=False)
    # SQLite permits multiple NULLs, but only one active turn per session.
    active_session_id = Column(Integer, unique=True, nullable=True)
    user_message_id = Column(Integer, nullable=False)
    assistant_message_id = Column(Integer, nullable=True)
    model = Column(String, nullable=True)
    status = Column(String, nullable=False, default="pending")


class SessionMemory(Base):
    __tablename__ = "session_memory"

    session_id = Column(Integer, primary_key=True)
    summary = Column(Text, nullable=False, default="")
    last_summarized_message_id = Column(Integer, nullable=False, default=0)
    version = Column(Integer, nullable=False, default=0)
