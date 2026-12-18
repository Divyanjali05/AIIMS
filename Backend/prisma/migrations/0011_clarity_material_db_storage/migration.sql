-- Uploaded Clarity material files kept in Postgres, for hosts without a lasting disk
CREATE TABLE IF NOT EXISTS "clarity_material_files" (
    "storage_key" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clarity_material_files_pkey" PRIMARY KEY ("storage_key")
);

-- PDF copy of a PPTX/DOCX/XLSX material, rendered page by page in the student viewer
ALTER TABLE "clarity_course_materials" ADD COLUMN IF NOT EXISTS "preview_storage_key" TEXT;
ALTER TABLE "clarity_course_materials" ADD COLUMN IF NOT EXISTS "preview_file_size_bytes" INTEGER;
