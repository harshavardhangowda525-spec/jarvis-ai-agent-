-- CreateTable
CREATE TABLE "AutopilotSettings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rules" JSONB NOT NULL,
    "emailSince" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AutopilotSettings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AutopilotSettings_userId_key" ON "AutopilotSettings"("userId");

-- CreateTable
CREATE TABLE "AutopilotItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "threadRef" TEXT,
    "counterpart" TEXT NOT NULL,
    "subject" TEXT,
    "incoming" TEXT NOT NULL,
    "reply" TEXT,
    "reason" TEXT,
    "amount" DOUBLE PRECISION,
    "meta" JSONB,
    "error" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AutopilotItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AutopilotItem_userId_channel_sourceId_key" ON "AutopilotItem"("userId", "channel", "sourceId");
CREATE INDEX "AutopilotItem_userId_createdAt_idx" ON "AutopilotItem"("userId", "createdAt");
CREATE INDEX "AutopilotItem_userId_status_idx" ON "AutopilotItem"("userId", "status");

-- CreateTable
CREATE TABLE "RazorpayEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" TEXT NOT NULL,
    "method" TEXT,
    "contact" TEXT,
    "email" TEXT,
    "description" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RazorpayEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RazorpayEvent_userId_entityId_event_key" ON "RazorpayEvent"("userId", "entityId", "event");
CREATE INDEX "RazorpayEvent_userId_at_idx" ON "RazorpayEvent"("userId", "at");
