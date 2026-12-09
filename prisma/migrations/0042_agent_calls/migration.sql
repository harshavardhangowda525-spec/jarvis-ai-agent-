-- Real phone calls through Sarvam's voice agent
CREATE TABLE "AgentCall" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "toNumber" TEXT NOT NULL,
    "toName" TEXT,
    "purpose" TEXT NOT NULL,
    "attemptId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'placing',
    "durationSec" DOUBLE PRECISION,
    "failure" TEXT,
    "transcript" JSONB,
    "variables" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "AgentCall_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AgentCall_attemptId_key" ON "AgentCall"("attemptId");
CREATE UNIQUE INDEX "AgentCall_tokenHash_key" ON "AgentCall"("tokenHash");
CREATE INDEX "AgentCall_userId_createdAt_idx" ON "AgentCall"("userId", "createdAt");
ALTER TABLE "AgentCall" ADD CONSTRAINT "AgentCall_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
