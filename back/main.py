import os
import shutil
import io
import csv
import json
import redis
from fastapi.responses import StreamingResponse, Response 
from fastapi.staticfiles import StaticFiles
from typing import List
from fastapi import FastAPI, Depends, File, UploadFile, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel 

from worker import process_document_task
from database import engine, get_db
from fastapi.middleware.cors import CORSMiddleware

import models
import schemas

# Create database tables
models.Base.metadata.create_all(bind=engine)

app = FastAPI(title="Async Document Processor")
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Allow Next.js frontend
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Ensure our upload directory exists
UPLOAD_DIR = "uploads"
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")
#we use decoded_responses=True so we get startings insted of raw bytes
redis_client = redis.from_url(REDIS_URL, decode_responses=True)

os.makedirs(UPLOAD_DIR, exist_ok=True)

@app.get("/")
def read_root():
    return {"message": "API is running. Database tables created."}

@app.get("/health")
def health_check(db: Session = Depends(get_db)):
    return {"status": "ok", "db_connection": "active"}

@app.post("/api/documents/upload", response_model=schemas.DocumentResponse)
def upload_document(file: UploadFile = File(...), db: Session = Depends(get_db)):
    # 1. Save the file to disk
    file_path = os.path.join(UPLOAD_DIR, file.filename)
    try:
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save file: {str(e)}")
    
    # 2. Create the Document record in the database
    db_document = models.Document(
        filename=file.filename,
        filepath=file_path
    )
    db.add(db_document)
    db.commit()
    db.refresh(db_document)
    
    # 3. Create the initial Job record (Status stands to QUEUED)
    db_job = models.Job(
        document_id=db_document.id,
        status=models.JobStatus.QUEUED
    )
    db.add(db_job)
    db.commit()
    
    # Refresh the document so it includes the newly attached job in the response
    db.refresh(db_document)
    
    # [FUTURE WORK]: This is exactly where we will trigger the Celery task in Phase 3.
    # .delay() sends the message to Redis insted of running it rightnow
    process_document_task.delay(db_job.id, db_document.id)
    
    return db_document


@app.get("/api/documents", response_model=List[schemas.DocumentResponse])
def list_documents(db: Session = Depends(get_db)):
    return db.query(models.Document).all()

@app.get("/api/documents/{doc_id}", response_model=schemas.DocumentResponse)
def get_document(doc_id: int, db: Session = Depends(get_db)):
    doc = db.query(models.Document).filter(models.Document.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return doc

@app.get("/api/jobs/{job_id}/stream")
def stream_job_progress(job_id: int):
    """
    Streams job progress updates to the client using Server-Sent Events (SSE).
    """
    def event_generator():
        pubsub = redis_client.pubsub()
        channel_name = f"job_progress_{job_id}"
        pubsub.subscribe(channel_name)
        
        try:
            for message in pubsub.listen():
                # We only care about actual messages, not subscription confirmations
                if message["type"] == "message":
                    # SSE format requires "data: <payload>\n\n"
                    yield f"data: {message['data']}\n\n"
                    
                    # Close the connection if the job is finished
                    data = json.loads(message['data'])
                    if data.get("status") in ["job_completed", "job_failed"]:
                        break
        finally:
            pubsub.unsubscribe(channel_name)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


class FinalizeData(BaseModel):
    extracted_title: str
    summary: str
    keywords: str

@app.put("/api/documents/{doc_id}/finalize")
def finalize_document(doc_id: int, data: FinalizeData, db: Session = Depends(get_db)):
    doc = db.query(models.Document).filter(models.Document.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    
    doc.extracted_title = data.extracted_title
    doc.summary = data.summary
    doc.keywords = data.keywords
    doc.is_finalized = True
    db.commit()
    return {"status": "success", "message": "Document finalized."}


@app.get("/api/documents/{doc_id}/export")
def export_document(doc_id: int, format: str = "json", db: Session = Depends(get_db)):
    doc = db.query(models.Document).filter(models.Document.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
        
    if format == "csv":
        output = io.StringIO()
        writer = csv.writer(output)
        # Write headers and data
        writer.writerow(["ID", "Filename", "Title", "Summary", "Keywords", "Finalized"])
        writer.writerow([doc.id, doc.filename, doc.extracted_title, doc.summary, doc.keywords, doc.is_finalized])
        
        return Response(
            content=output.getvalue(), 
            media_type="text/csv",
            # The 'attachment' header forces the browser to download the file!
            headers={"Content-Disposition": f"attachment; filename=document_{doc.id}.csv"}
        )
    
    # Safely convert the SQLAlchemy object to a clean dictionary
    doc_data = {
        "id": doc.id,
        "filename": doc.filename,
        "extracted_title": doc.extracted_title,
        "category": doc.category,
        "summary": doc.summary,
        "keywords": doc.keywords,
        "is_finalized": doc.is_finalized
    }
    
    # Force the JSON to download as a file attachment instead of opening in a new tab
    return Response(
        content=json.dumps(doc_data, indent=4),
        media_type="application/json",
        headers={"Content-Disposition": f"attachment; filename=document_{doc.id}.json"}
    )





@app.post("/api/documents/{doc_id}/retry")
def retry_document_job(doc_id: int, db: Session = Depends(get_db)):
    doc = db.query(models.Document).filter(models.Document.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    
    # Check if the latest job is actually failed (optional safeguard)
    latest_job = db.query(models.Job).filter(models.Job.document_id == doc.id).order_by(models.Job.id.desc()).first()
    if latest_job and latest_job.status in [models.JobStatus.QUEUED, models.JobStatus.PROCESSING]:
        raise HTTPException(status_code=400, detail="A job is already running for this document.")

    # Create a fresh job record for the retry
    db_job = models.Job(
        document_id=doc.id,
        status=models.JobStatus.QUEUED
    )
    db.add(db_job)
    db.commit()
    db.refresh(db_job)
    
    # Trigger the background worker again
    process_document_task.delay(db_job.id, doc.id)
    
    return {"status": "success", "message": "Job retried successfully.", "job_id": db_job.id}
