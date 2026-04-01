from pydantic import BaseModel
from datetime import datetime
from typing import Optional, List
from models import JobStatus

class JobBase(BaseModel):
    status: JobStatus
    error_message: Optional[str] = None
    created_at: datetime
    updated_at: Optional[datetime] = None

class JobResponse(JobBase):
    id: int
    document_id: int

    class Config:
        from_attributes = True

class DocumentBase(BaseModel):
    filename: str
    extracted_title: Optional[str] = None
    category: Optional[str] = None
    summary: Optional[str] = None
    keywords: Optional[str] = None
    is_finalized: bool

class DocumentResponse(DocumentBase):
    id: int
    created_at: datetime
    jobs: List[JobResponse] = []

    class Config:
        from_attributes = True


