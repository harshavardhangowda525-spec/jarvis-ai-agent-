-- CreateTable
CREATE TABLE "PulseConfig" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "lastRunAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PulseConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PulseLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "followupId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "contact" TEXT,
    "channel" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "note" TEXT,
    "due" TIMESTAMP(3),
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "waJobId" TEXT,
    "emailThreadId" TEXT,
    "emailMsgId" TEXT,
    "sentAt" TIMESTAMP(3),
    "outcome" TEXT,
    "handover" TEXT,
    "pendingReports" JSONB NOT NULL DEFAULT '[]',
    "reportedAt" TIMESTAMP(3),
    "skipped" TEXT,
    "lastReply" TEXT,
    "lastReplyAt" TIMESTAMP(3),
    "replyKind" TEXT,
    "ackSent" BOOLEAN NOT NULL DEFAULT false,
    "optOut" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PulseLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PulseConfig_userId_key" ON "PulseConfig"("userId");

-- CreateIndex
CREATE INDEX "PulseLog_userId_status_idx" ON "PulseLog"("userId", "status");

-- CreateIndex
CREATE INDEX "PulseLog_userId_clientId_idx" ON "PulseLog"("userId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "PulseLog_userId_followupId_key" ON "PulseLog"("userId", "followupId");

-- AddForeignKey
ALTER TABLE "PulseConfig" ADD CONSTRAINT "PulseConfig_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PulseLog" ADD CONSTRAINT "PulseLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

