## Hi! big Bro
A full-stack asynchronous document processing application. Users can upload documents (PDF, TXT), which are then handed off to a background worker for parsing, text analysis, and data extraction. The system features live progress tracking, data review/finalization, and CSV/JSON export capabilities.

---

## Architecture Overview
The system is built on a modern, decoupled asynchronous architecture:

* **Frontend:** Next.js with TypeScript and Tailwind CSS.
* **Backend API:** FastAPI (Python). Handles HTTP requests, file uploads, and database transactions.
* **Message Broker & Pub/Sub:** Redis. Acts as the queue for background tasks and the Pub/Sub channel for live progress events.
* **Background Worker:** Celery. Picks up jobs from Redis, performs the heavy lifting (file reading, text parsing, keyword extraction), and publishes progress updates.
* **Database:** PostgreSQL. Stores document metadata, extracted structured data, and job statuses via SQLAlchemy ORM.

---

## Setup Instructions
You dont need to worry, thats a Continer applicaton so Relex and take beer.
### Prerequisites
* Docker and Docker Compose (Recommended)
* Node.js 18+ (If running frontend locally)
* Python 3.10+ (If running backend locally)

### Option 1: Docker Compose (Recommended)
If you have a `docker-compose.yml` configured for this stack, simply ensure Docker is running on your machine. No local Python or Node installations are strictly necessary.

### Option 2: Local Setup
1.  **Backend:**
    * Create a virtual environment: `python -m venv venv`
    * Activate it and install dependencies: `for installing which Dependecy you need. please visit requirement.txt`
    * Ensure a local PostgreSQL and Redis instance are running.
2.  **Frontend:**
    * Navigate to the frontend directory.
    * Install dependencies: `npm install`

---

## Run Steps

# Using Docker Compose (Recommended)
1. Clone the repository and navigate to the root directory.(UploadFile)
2. Run the following command to build and start all services (Postgres, Redis, FastAPI, Celery, Next.js):
   ```open bash
   docker-compose up --build
   ```
3. The application will be available at:
   * **Frontend:** `http://localhost:3000`
   * **Backend API Docs:** `http://localhost:8000/docs`

### Manual Run (Without Docker)
1. **Start Redis & Postgres:** Ensure these services are running on their default ports.
2. **Start the FastAPI Backend:**
   ```Open bash
   uvicorn main:app --reload --port 8000
   ```
3. **Start the Celery Worker:**
   ```bash
   celery -A celery_app worker --loglevel=info
   ```
4. **Start the Next.js Frontend:**
   ```bash
   npm run dev
   ```

---

## Assumptions
* **Document Types:** It is assumed users will primarily upload `.pdf OR .text` files. 
* **Data Extraction:** To fulfill the assignment without relying on external paid OCR APIs, text extraction assumes the PDFs contain extractable text layers (not pure image scans). 
* **Job Scale:** It is assumed jobs take a few seconds to process, justifying the implementation of an async queue rather than blocking the main thread.

---

## Tradeoffs
* **Dashboard Polling vs. WebSockets:** To maintain a clean and reliable dashboard state, the frontend uses short-polling (every 3 seconds) *only* when there are active jobs processing. While WebSockets or SSE provide truer real-time updates, targeted polling reduces connection overhead and complexity for the main list view, that is why i choose short-polling.
* **Inline Editing vs. Separate Route:** Instead of dealing with complex Next.js dynamic routing states for document details, the UI relies on an expandable table row. This trades a dedicated URL (`/documents/[id]`) for a smoother, single-page user experience where context (the dashboard) is never lost.
* **Local File Storage:** Uploaded files are saved directly to a local `/uploads` directory.

---

## Limitations
* **Basic Text Analysis:** The keyword extraction relies on standard Python string manipulation and frequency counting (regex and `collections.Counter`) rather than advanced NLP models (like spaCy). It filters basic stop words but may not capture complex compound phrases.
* **File Cleanup:** There is currently no automated lifecycle management (cron job) to delete old physical files from the `uploads/` directory to free up disk space.

---

## AI Usage Disclosure
*As requested by the assignment guidelines:* I utilize AI tools (Google Gemini) were utilized during the development of this project. Specifically, AI was used as an assistant to help scaffold the architect the Celery/Redis background worker, and debug routing issues. All business logic, pipeline, system design, and architectural alignments were build and verified by the developer.

***
