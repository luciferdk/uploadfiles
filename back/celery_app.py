import os
from celery import Celery

#This shit is setting up my background task system. it's creating an instance and use Redis as the message broker to manage task and defile the queue"main-queue"

# Pull the Redis URL from our docker-compose environment variables
REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")

celery_app = Celery(
    "worker",
    broker=REDIS_URL,
    backend=REDIS_URL
)

# Optional but good practice: define a specific queue
celery_app.conf.task_routes = {
    "worker.process_document_task": "main-queue"
}
