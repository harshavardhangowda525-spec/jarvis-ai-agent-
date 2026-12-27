/**
 * The Prisma model types with the former list fields typed as lists (D1 stores them as JSON; db-lists.ts
 * hands them back as lists). Import these instead of the same names from "@prisma/client".
 */
import type * as P from "@prisma/client";

export type Note = Omit<P.Note, "tags"> & { tags: string[] };
export type DarwinLead = Omit<P.DarwinLead, "verifiedFields"> & { verifiedFields: string[] };
export type EvDaily = Omit<P.EvDaily, "hashtags" | "beats"> & { hashtags: string[]; beats: string[] };
export type DarwinDailyRun = Omit<P.DarwinDailyRun, "exhaustedCombos" | "reasons"> & { exhaustedCombos: string[]; reasons: string[] };
export type DarwinCandidate = Omit<P.DarwinCandidate, "reasons"> & { reasons: string[] };
export type RobinLead = Omit<P.RobinLead, "darwinAliases"> & { darwinAliases: string[] };
export type GateCredential = Omit<P.GateCredential, "transports"> & { transports: string[] };
export type DarwinIgRun = Omit<P.DarwinIgRun, "exhausted" | "reasons"> & { exhausted: string[]; reasons: string[] };
export type DarwinIgLead = Omit<P.DarwinIgLead, "instagramEvidence" | "websiteReasons"> & { instagramEvidence: string[]; websiteReasons: string[] };
export type DarwinIgCheck = Omit<P.DarwinIgCheck, "reasons"> & { reasons: string[] };
export type AgentJob = Omit<P.AgentJob, "dependsOn"> & { dependsOn: string[] };
export type Prospect = Omit<P.Prospect, "signals" | "interestedServices"> & { signals: string[]; interestedServices: string[] };
export type MapsFinder = Omit<P.MapsFinder, "scheduleDays" | "categories" | "areas"> & { scheduleDays: number[]; categories: string[]; areas: string[] };
export type CallSettings = Omit<P.CallSettings, "days"> & { days: number[] };
export type Contact = Omit<P.Contact, "aliases"> & { aliases: string[] };
