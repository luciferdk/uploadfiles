import os
import json
import re
from collections import Counter
import PyPDF2  
import redis
from celery_app import celery_app
from database import SessionLocal
import models

# Connect to Redis for Pub/Sub
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")
redis_client = redis.from_url(REDIS_URL)

def extract_text_from_file(filepath: str) -> str:
    """Helper function to actually open and read the file."""
    text = ""
    if not os.path.exists(filepath):
        raise FileNotFoundError(f"Could not find file at {filepath}")

    try:
        # If it's a PDF, extract text page by page
        if filepath.lower().endswith('.pdf'):
            with open(filepath, 'rb') as f:
                reader = PyPDF2.PdfReader(f)
                for page in reader.pages:
                    extracted = page.extract_text()
                    if extracted:
                        text += extracted + "\n"
        else:
            # Fallback for plain text, CSV, etc.
            with open(filepath, 'r', encoding='utf-8', errors='ignore') as f:
                text = f.read()
    except Exception as e:
        raise Exception(f"Failed to read file content: {str(e)}")
        
    return text.strip()

def analyze_document_content(text: str, filename: str) -> dict:
    """Helper function to analyze the text and extract meaningful fields."""
    if not text:
        return {
            "title": os.path.splitext(filename)[0],
            "category": "Unknown",
            "summary": "No readable text found in document.",
            "keywords": "N/A"
        }

    # 1. Extract Title: Take the first meaningful line of the document
    lines = [line.strip() for line in text.split('\n') if len(line.strip()) > 5]
    title = lines[0] if lines else os.path.splitext(filename)[0]
    if len(title) > 100:
        title = title[:97] + "..."

    # 2. Guess Category: Look for specific clues in the text
    text_lower = text.lower()
    if "invoice" in text_lower or "total amount" in text_lower:
        category = "Invoice"
    elif "assignment" in text_lower or "student" in text_lower or "university" in text_lower or "mca" in text_lower:
        category = "Academic / Education"
    elif "experience" in text_lower and ("resume" in text_lower or "skills" in text_lower):
        category = "Resume / CV"
    elif "contract" in text_lower or "agreement" in text_lower:
        category = "Legal Document"
    else:
        category = "General Document"

    # 3. Generate Summary: Grab the first ~250 characters of actual text
    clean_text = re.sub(r'\s+', ' ', text) # Flatten newlines
    summary = clean_text[:250] + "..." if len(clean_text) > 250 else clean_text

    # 4. Extract Keywords: Find the most common meaningful words
    # Get all words longer than 4 characters
    words = re.findall(r'\b[a-z]{5,}\b', text_lower)
    stop_words = {"which", "there", "their", "about", "would", "these", "other", "where"}
    filtered_words = [w for w in words if w not in stop_words]
    
    # Get the 5 most common words
    most_common = [word for word, count in Counter(filtered_words).most_common(5)]
    keywords = ", ".join(most_common) if most_common else "N/A"

    return {
        "title": title,
        "category": category,
        "summary": summary,
        "keywords": keywords
    }


@celery_app.task(name="worker.process_document_task")
def process_document_task(job_id: int, document_id: int):
    db = SessionLocal()
    channel_name = f"job_progress_{job_id}"
    
    def publish_progress(status: str, progress: int):
        message = json.dumps({"job_id": job_id, "status": status, "progress": progress})
        redis_client.publish(channel_name, message)

    try:
        job = db.query(models.Job).filter(models.Job.id == job_id).first()
        document = db.query(models.Document).filter(models.Document.id == document_id).first()
        
        if not job or not document:
            return "Job or Document not found"
        
        job.status = models.JobStatus.PROCESSING
        db.commit()
        publish_progress("job_started", 10)

        # Step 1: Parse the file to get raw text
        publish_progress("document_parsing_started", 20)
        raw_text = extract_text_from_file(document.filepath)
        publish_progress("document_parsing_completed", 50)

        # Step 2: Analyze the text to extract fields
        publish_progress("field_extraction_started", 60)
        analysis_results = analyze_document_content(raw_text, document.filename)
        publish_progress("field_extraction_completed", 90)

        # Step 3: Update database with GENUINE data
        document.extracted_title = analysis_results["title"]
        document.category = analysis_results["category"] 
        document.summary = analysis_results["summary"]
        document.keywords = analysis_results["keywords"]
        db.commit()

        # Mark Job as COMPLETED
        job.status = models.JobStatus.COMPLETED
        db.commit()
        publish_progress("job_completed", 100)

        return f"Job {job_id} completed successfully."

    except Exception as e:
        db.rollback()
        job = db.query(models.Job).filter(models.Job.id == job_id).first()
        if job:
            job.status = models.JobStatus.FAILED
            job.error_message = str(e)
            db.commit()
        publish_progress("job_failed", 0)
        return f"Job {job_id} failed: {str(e)}"
    finally:
        db.close()
