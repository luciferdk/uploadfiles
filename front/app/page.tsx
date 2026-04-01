"use client";

import { useState, useEffect, useMemo } from "react";
import React from "react";

interface Job {
  id: number;
  status: string;
  created_at: string;
}

interface Document {
  id: number;
  filename: string;
  extracted_title?: string;
  category?: string;
  summary?: string;
  keywords?: string;
  is_finalized: boolean;
  jobs: Job[];
}

export default function Dashboard() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isPolling, setIsPolling] = useState(false);

  // UI State for expanded details
  const [expandedDocId, setExpandedDocId] = useState<number | null>(null);
  const [editFormData, setEditFormData] = useState({ title: "", summary: "", keywords: "" });
  const [saving, setSaving] = useState(false);

  // Search, Filter, Sort State
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");

  const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

  const fetchDocuments = async () => {
    try {
      const res = await fetch(`${API_URL}/api/documents`);
      if (res.ok) {
        const data = await res.json();
        setDocuments(data);
        return data;
      }
    } catch (error) {
      console.error("Failed to fetch documents:", error);
    }
  };

  useEffect(() => {
    const init = async () => {
      const data = await fetchDocuments();
      if (!data) return;
      const hasActiveJob = data.some((doc: Document) =>
        doc.jobs.some((job: Job) => job.status === "Queued" || job.status === "Processing")
      );
      if (hasActiveJob) setIsPolling(true);
    };
    init();
  }, []);

  useEffect(() => {
    if (!isPolling) return;
    const interval = setInterval(async () => {
      const data = await fetchDocuments();
      if (!data) return;
      const hasActiveJob = data.some((doc: Document) =>
        doc.jobs.some((job: Job) => job.status === "Queued" || job.status === "Processing")
      );
      if (!hasActiveJob) setIsPolling(false);
    }, 3000);
    return () => clearInterval(interval);
  }, [isPolling]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    const formData = new FormData();
    formData.append("file", file);
    try {
      const res = await fetch(`${API_URL}/api/documents/upload`, {
        method: "POST",
        body: formData,
      });
      if (res.ok) {
        setFile(null);
        (document.getElementById("file-upload") as HTMLInputElement).value = "";
        await fetchDocuments();
        setIsPolling(true);
      } else {
        alert("Upload failed.");
      }
    } catch (error) {
      console.error("Upload error:", error);
    } finally {
      setUploading(false);
    }
  };

  const handleRetry = async (docId: number) => {
    try {
      const res = await fetch(`${API_URL}/api/documents/${docId}/retry`, { method: "POST" });
      if (res.ok) {
        await fetchDocuments();
        setIsPolling(true);
      } else {
        alert("Failed to retry job.");
      }
    } catch (error) {
      console.error("Retry error:", error);
    }
  };

  // Toggle the expanded row and pre-fill the form data
  const toggleDetails = (doc: Document) => {
    if (expandedDocId === doc.id) {
      setExpandedDocId(null);
    } else {
      setExpandedDocId(doc.id);
      setEditFormData({
        title: doc.extracted_title || "",
        summary: doc.summary || "",
        keywords: doc.keywords || "",
      });
    }
  };

  // Handle finalizing the document directly from the dashboard
  const handleFinalize = async (docId: number) => {
    setSaving(true);
    try {
      const res = await fetch(`${API_URL}/api/documents/${docId}/finalize`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extracted_title: editFormData.title,
          summary: editFormData.summary,
          keywords: editFormData.keywords,
        }),
      });

      if (res.ok) {
        await fetchDocuments();
        setExpandedDocId(null); // Close the row after saving
      } else {
        alert("Failed to finalize document.");
      }
    } catch (error) {
      console.error("Finalize error:", error);
    } finally {
      setSaving(false);
    }
  };

  const filteredAndSortedDocs = useMemo(() => {
    let result = [...documents];
    if (searchTerm) {
      result = result.filter(doc => doc.filename.toLowerCase().includes(searchTerm.toLowerCase()));
    }
    if (statusFilter !== "All") {
      result = result.filter(doc => {
        const latestJob = doc.jobs[doc.jobs.length - 1];
        return latestJob?.status === statusFilter;
      });
    }
    result.sort((a, b) => (sortOrder === "newest" ? b.id - a.id : a.id - b.id));
    return result;
  }, [documents, searchTerm, statusFilter, sortOrder]);

  const exportAsJSON = () => {
    const exportData = filteredAndSortedDocs.map((doc) => {
      const latestJob = doc.jobs[doc.jobs.length - 1];
      return {
        title: doc.extracted_title || "N/A",
        category: doc.category || "N/A",
        summary: doc.summary || "N/A",
        extracted_keywords: doc.keywords || "N/A",
        status: latestJob?.status || "Unknown",
      };
    });
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "dashboard_export.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const exportAsCSV = () => {
    const headers = ["Title", "Category", "Summary", "Extracted Keywords", "Status"];
    const csvRows = [headers.join(",")];
    filteredAndSortedDocs.forEach((doc) => {
      const latestJob = doc.jobs[doc.jobs.length - 1];
      const row = [
        `"${(doc.extracted_title || "N/A").replace(/"/g, '""')}"`,
        `"${(doc.category || "N/A").replace(/"/g, '""')}"`,
        `"${(doc.summary || "N/A").replace(/"/g, '""')}"`,
        `"${(doc.keywords || "N/A").replace(/"/g, '""')}"`,
        `"${latestJob?.status || "Unknown"}"`,
      ];
      csvRows.push(row.join(","));
    });
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "dashboard_export.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto p-8 text-gray-900 dark:text-gray-100">
      <h1 className="text-3xl font-bold mb-8">Async Document Processing</h1>

      <div className="bg-gray-100 dark:bg-gray-800 p-6 rounded-lg mb-8 border border-gray-200 dark:border-gray-700">
        <h2 className="text-xl font-semibold mb-4">Upload New Document</h2>
        <form onSubmit={handleUpload} className="flex gap-4 items-center">
          <input
            id="file-upload"
            type="file"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 dark:file:bg-gray-700 dark:file:text-blue-400"
            required
          />
          <button type="submit" disabled={!file || uploading} className="bg-blue-600 text-white px-6 py-2 rounded hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap">
            {uploading ? "Uploading..." : "Upload & Process"}
          </button>
        </form>
      </div>

      <div>
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center mb-4 gap-4">
          <h2 className="text-xl font-semibold">
            Document Jobs {isPolling && <span className="text-sm text-blue-500 animate-pulse ml-2">(Live Sync)</span>}
          </h2>
          
          <div className="flex flex-wrap gap-3 text-sm items-center">
            <button onClick={exportAsCSV} className="bg-green-600 text-white px-3 py-2 rounded hover:bg-green-700 font-semibold shadow-sm">⬇ CSV</button>
            <button onClick={exportAsJSON} className="bg-yellow-600 text-white px-3 py-2 rounded hover:bg-yellow-700 font-semibold shadow-sm mr-4">⬇ JSON</button>

            <input 
              type="text" placeholder="Search filename..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
              className="p-2 border rounded dark:bg-gray-800 dark:border-gray-700"
            />
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="p-2 border rounded dark:bg-gray-800 dark:border-gray-700">
              <option value="All">All Statuses</option>
              <option value="Queued">Queued</option>
              <option value="Processing">Processing</option>
              <option value="Completed">Completed</option>
              <option value="Failed">Failed</option>
            </select>
            <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value as "newest" | "oldest")} className="p-2 border rounded dark:bg-gray-800 dark:border-gray-700">
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg shadow border border-gray-200 dark:border-gray-700">
          <table className="min-w-full bg-white dark:bg-gray-900 text-sm md:text-base">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-800 border-b dark:border-gray-700">
                <th className="py-3 px-4 text-left font-semibold">ID</th>
                <th className="py-3 px-4 text-left font-semibold">Filename</th>
                <th className="py-3 px-4 text-left font-semibold">Status</th>
                <th className="py-3 px-4 text-left font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredAndSortedDocs.map((doc) => {
                const latestJob = doc.jobs[doc.jobs.length - 1];
                const isFailed = latestJob?.status === "Failed";
                const isExpanded = expandedDocId === doc.id;

                return (
                  <React.Fragment key={doc.id}>
                    <tr className="border-b hover:bg-gray-50 dark:hover:bg-gray-800">
                      <td className="py-3 px-4 whitespace-nowrap">{doc.id}</td>
                      <td className="py-3 px-4 font-medium">{doc.filename}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`px-2 py-1 rounded text-xs font-semibold 
                          ${latestJob?.status === "Completed" ? "bg-green-100 text-green-800" : isFailed ? "bg-red-100 text-red-800" : "bg-yellow-100 text-yellow-800"}`}>
                          {latestJob?.status || "Unknown"}
                        </span>
                        {doc.is_finalized && <span className="ml-2 px-2 py-1 bg-blue-100 text-blue-800 rounded text-xs font-bold">Finalized</span>}
                      </td>
                      <td className="py-3 px-4 flex gap-3 whitespace-nowrap">
                        <button 
                          onClick={() => toggleDetails(doc)} 
                          className="text-blue-600 dark:text-blue-400 hover:underline font-semibold"
                        >
                          {isExpanded ? "Hide Details ↑" : "View Details ↓"}
                        </button>
                        {isFailed && (
                          <button onClick={() => handleRetry(doc.id)} className="text-red-600 hover:underline font-semibold">
                            Retry ↺
                          </button>
                        )}
                      </td>
                    </tr>

                    {/* EXPANDED DETAILS ROW */}
                    {isExpanded && (
                      <tr className="bg-gray-50 dark:bg-gray-800 border-b border-gray-300 dark:border-gray-600">
                        <td colSpan={4} className="p-6">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="col-span-1 md:col-span-2">
                              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide">Extracted Title</label>
                              <input 
                                type="text" 
                                value={editFormData.title} 
                                onChange={(e) => setEditFormData({...editFormData, title: e.target.value})}
                                disabled={doc.is_finalized}
                                className="mt-1 w-full p-2 border rounded dark:bg-gray-900 dark:border-gray-700 disabled:opacity-70 font-semibold"
                              />
                            </div>
                            
                            <div className="col-span-1 md:col-span-2">
                              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide">Category</label>
                              <input 
                                type="text" 
                                value={doc.category || "Unknown"} 
                                disabled
                                className="mt-1 w-full p-2 border rounded bg-gray-100 dark:bg-gray-900 dark:border-gray-700 opacity-70"
                              />
                            </div>

                            <div className="col-span-1 md:col-span-2">
                              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide">Summary</label>
                              <textarea 
                                value={editFormData.summary} 
                                onChange={(e) => setEditFormData({...editFormData, summary: e.target.value})}
                                disabled={doc.is_finalized}
                                rows={3}
                                className="mt-1 w-full p-2 border rounded dark:bg-gray-900 dark:border-gray-700 disabled:opacity-70"
                              />
                            </div>

                            <div className="col-span-1 md:col-span-2">
                              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide">Keywords</label>
                              <input 
                                type="text" 
                                value={editFormData.keywords} 
                                onChange={(e) => setEditFormData({...editFormData, keywords: e.target.value})}
                                disabled={doc.is_finalized}
                                className="mt-1 w-full p-2 border rounded dark:bg-gray-900 dark:border-gray-700 disabled:opacity-70"
                              />
                            </div>

                            {!doc.is_finalized && latestJob?.status === "Completed" && (
                              <div className="col-span-1 md:col-span-2 mt-2 flex justify-end">
                                <button 
                                  onClick={() => handleFinalize(doc.id)}
                                  disabled={saving}
                                  className="bg-blue-600 text-white px-6 py-2 rounded shadow hover:bg-blue-700 font-bold disabled:opacity-50"
                                >
                                  {saving ? "Saving..." : "Finalize Document"}
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {filteredAndSortedDocs.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-gray-500">
                    No documents match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
