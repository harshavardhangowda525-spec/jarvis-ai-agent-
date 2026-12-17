-- AlterTable
ALTER TABLE "Memory" ADD COLUMN     "confidence" DOUBLE PRECISION,
ADD COLUMN     "dueAt" TIMESTAMP(3),
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'note',
ADD COLUMN     "sourceRef" TEXT;

-- CreateTable
CREATE TABLE "IgSnapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "age" TEXT NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metrics" JSONB NOT NULL,

    CONSTRAINT "IgSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IgLead" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "need" TEXT,
    "source" TEXT NOT NULL DEFAULT 'unknown',
    "postId" TEXT,
    "evidence" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'lead',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IgLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IgPattern" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sourceKind" TEXT NOT NULL,
    "account" TEXT,
    "hookType" TEXT,
    "hookStructure" TEXT,
    "topic" TEXT,
    "format" TEXT,
    "lengthSec" DOUBLE PRECISION,
    "pacing" TEXT,
    "trigger" TEXT,
    "cta" TEXT,
    "why" TEXT,
    "label" TEXT NOT NULL DEFAULT 'Guess',
    "multiple" DOUBLE PRECISION,
    "basis" TEXT,
    "data" JSONB,
    "postedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IgPattern_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IgIdea" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "hook" TEXT NOT NULL,
    "script" TEXT NOT NULL,
    "shots" JSONB NOT NULL,
    "onScreen" TEXT,
    "caption" TEXT,
    "cta" TEXT,
    "evidence" JSONB NOT NULL,
    "effort" TEXT,
    "leadPotential" TEXT,
    "confidence" TEXT,
    "spoken" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "fingerprint" TEXT NOT NULL,
    "spokenAt" TIMESTAMP(3),
    "remindAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IgIdea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IgExperiment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bottleneck" TEXT NOT NULL,
    "hypothesis" TEXT NOT NULL,
    "change" TEXT NOT NULL,
    "measure" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "baseline" JSONB,
    "result" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "IgExperiment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 2,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "spoken" TEXT,
    "data" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "speakAfter" TIMESTAMP(3),
    "speakBy" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Notice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "inTok" INTEGER NOT NULL DEFAULT 0,
    "outTok" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IgSnapshot_userId_takenAt_idx" ON "IgSnapshot"("userId", "takenAt");

-- CreateIndex
CREATE UNIQUE INDEX "IgSnapshot_postId_age_key" ON "IgSnapshot"("postId", "age");

-- CreateIndex
CREATE INDEX "IgLead_userId_createdAt_idx" ON "IgLead"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "IgPattern_userId_createdAt_idx" ON "IgPattern"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IgPattern_userId_sourceUrl_key" ON "IgPattern"("userId", "sourceUrl");

-- CreateIndex
CREATE INDEX "IgIdea_userId_day_idx" ON "IgIdea"("userId", "day");

-- CreateIndex
CREATE INDEX "IgIdea_userId_createdAt_idx" ON "IgIdea"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "IgExperiment_userId_status_idx" ON "IgExperiment"("userId", "status");

-- CreateIndex
CREATE INDEX "Notice_userId_status_priority_idx" ON "Notice"("userId", "status", "priority");

-- CreateIndex
CREATE INDEX "Notice_userId_createdAt_idx" ON "Notice"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notice_userId_key_key" ON "Notice"("userId", "key");

-- CreateIndex
CREATE INDEX "AiUsage_userId_day_idx" ON "AiUsage"("userId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "AiUsage_userId_day_feature_provider_key" ON "AiUsage"("userId", "day", "feature", "provider");

-- AddForeignKey
ALTER TABLE "IgSnapshot" ADD CONSTRAINT "IgSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IgLead" ADD CONSTRAINT "IgLead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IgPattern" ADD CONSTRAINT "IgPattern_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IgIdea" ADD CONSTRAINT "IgIdea_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IgExperiment" ADD CONSTRAINT "IgExperiment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsage" ADD CONSTRAINT "AiUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

