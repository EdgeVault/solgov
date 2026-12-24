// How much money sits inside each program, read once a day by sentinel/src/program-money.ts.

export interface UpgradeKey { address: string; multisig: string | null; wallet: boolean }
export interface ProgramMoney { usd: number; how: 'read' | 'llama' | 'none'; unpriced: number; readAt: string; key?: UpgradeKey }
export interface LiveProgramMoney { scannedAt: string; programs: Record<string, ProgramMoney> }

export const isProgramMoney = (x: unknown): x is LiveProgramMoney => {
  const s = x as LiveProgramMoney | null
  return !!s && typeof s === 'object' && typeof s.scannedAt === 'string' && !!s.programs && Object.values(s.programs).every((p) => typeof p?.usd === 'number' && typeof p.readAt === 'string')
}
