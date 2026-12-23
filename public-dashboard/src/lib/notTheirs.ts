// Addresses left out of the live data because their published source or documentation belongs to a
// different project from the one the scan list groups them with.
//   7FaMy, BPdkM                 a separate prediction game
//   omnix, 1XEcK                 Omnipair
//   JAZWc, Fk1Rp, DrFv2          Across
//   219m4, A8W6A, 9Xnbn, HB3bo   the bridge for the ZAMA token (A8W6A is listed in Zama's docs)
const PROGRAMS = new Set([
  '7FaMyGiTVdjm8dd3PxpjjCX15ibbmuE1zWVFX2PHxYUK',
  'omnixgS8fnqHfCcTGKWj6JtKjzpJZ1Y5y9pyFkQDkYE',
  'JAZWcGrpSWNPTBj8QtJ9UyQqhJCDhG9GJkDeMf5NQBiq',
  'Fk1RpqsfeWt8KnFCTW9NQVdVxYvxuqjGn6iPB9wrmM8h',
  '219m42qCuVirVvWs5GnkuX4aWFx5pX6D9RSTE1vsV5WS',
  'A8W6AL4JhE4EDDcfXZ1Q8vQpwp83AnPj4UZ6y86gVFKN',
]);
const MULTISIGS = new Set([
  'BPdkMGWnttz4izo6RD6pXpcbVgGiqD2GR3Jds7HvaXEE',
  '1XEcKnazz6RVxiv6dwqgW45PQxUmYNyqHJpTohPaFzz',
  'DrFv23CkTxu84aAYCK7cvUP3zBvFGz2ruuCXuuyPZWbV',
  '9XnbnSvCk33J5Daxc9uJ2MxySTKPuM1KKoFJNmaAk7tN',
  'HB3boZwyCUmjCo2uPWfVS2WKYmdgGv2XVpRgUaX5CkxC',
]);

export const isNotTheirs = (address: string | null | undefined) => !!address && (MULTISIGS.has(address) || PROGRAMS.has(address));

type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const kept = (list: unknown, id: string) => (Array.isArray(list) ? list.filter(x => !PROGRAMS.has(x?.[id])) : list);

export function dropNotTheirs(state: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(state)) if (k.startsWith('_') || !MULTISIGS.has(v?.address)) out[k] = v;

  if (Array.isArray(out._activityLog)) out._activityLog = out._activityLog.filter((e: Obj) => !MULTISIGS.has(e?.multisig));
  if (isObj(out._independence) && Array.isArray(out._independence.groups)) {
    // Every group affected holds two multisigs, so nothing is left to compare once one goes.
    out._independence = { ...out._independence, groups: out._independence.groups.filter((g: Obj) => !g?.multisigs?.some((m: Obj) => MULTISIGS.has(m?.address))) };
  }
  if (isObj(out._verifiedBuilds) && Array.isArray(out._verifiedBuilds.programs)) {
    const programs = kept(out._verifiedBuilds.programs, 'programId') as Obj[];
    const protocols: Obj = { ...out._verifiedBuilds.protocols };
    for (const name of new Set(out._verifiedBuilds.programs.filter((p: Obj) => PROGRAMS.has(p?.programId)).map((p: Obj) => p.protocol as string))) {
      const own = programs.filter(p => p.protocol === name), n = own.filter(p => p.verified === true).length;
      if (isObj(protocols[name])) protocols[name] = { ...protocols[name], anyVerified: n > 0, verifiedCount: n, totalPrograms: own.length, unknownCount: own.filter(p => p.verified === null).length };
    }
    out._verifiedBuilds = { ...out._verifiedBuilds, programs, protocols };
  }
  if (isObj(out._tokenTransparency)) out._tokenTransparency = { ...out._tokenTransparency, programs: kept(out._tokenTransparency.programs, 'programId') };
  if (isObj(out._pendingUpgrades)) out._pendingUpgrades = { ...out._pendingUpgrades, results: Array.isArray(out._pendingUpgrades.results) ? out._pendingUpgrades.results.filter((r: Obj) => !MULTISIGS.has(r?.multisig)) : out._pendingUpgrades.results };
  for (const key of ['_adminPath', '_publicCommitsAhead']) if (isObj(out[key])) out[key] = { ...out[key], results: kept(out[key].results, 'program') };
  if (isObj(out._programDeploys) && isObj(out._programDeploys.programs)) {
    const own = (list: Obj) => Object.fromEntries(Object.entries(list).filter(([id]) => !PROGRAMS.has(id)));
    out._programDeploys = { ...out._programDeploys, programs: own(out._programDeploys.programs) };
    const more = out._programDeploys.keyPrograms;
    if (isObj(more) && isObj(more.programs)) out._programDeploys.keyPrograms = { ...more, programs: own(more.programs) };
  }
  return out;
}
