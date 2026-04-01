import os
import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

#This is simply setting up to the database opening database port to travel data :(

# Read the database URL from the environment variable set in docker-compose
DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres:password@db:5432/async_docs")

engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
