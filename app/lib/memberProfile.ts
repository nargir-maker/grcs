// Shared member-profile model: parses a `members/{id}` Firestore document into
// the shape used by the profile page, a member's public profile page and the
// member comparison. Read-only — nothing here writes to Firestore.

import { parseIsr, type IsrCert } from '@/app/lib/isr';
import { parseSrChallenge, type SrChallengeEntry } from '@/app/lib/srChallenge';

export interface BrevetEvent {
  n: string;   // name
  d: number;   // distance
  t: string;   // type
  as: number;  // ascent
  dt: string;  // date
  og: string;  // organizer
  acp: string;
  har: string;
  mt: string;  // time limit
  rt: string;  // ride time
  rm?: string; // 'pre' | 'post' ride mode (self-recorded pre/post-ride)
  ds?: string; // legacy Preride/Postride convention
  rawD?: string; // distance exactly as stored (e.g. '200'), for SR rules
}

export interface YearData {
  km: number;
  brevets: number;
  events: BrevetEvent[];
}

export interface MemberProfile {
  id: string;
  firstName: string;
  lastName: string;
  firstNameEn: string;
  lastNameEn: string;
  fatherNameEl: string;
  gender: string;
  lepoteId: string;
  harId: string;
  profileType: string;
  accountType: string;
  isInsured: boolean;
  insuranceValue: string;
  deleted: boolean;
  totalKm: number;
  totalBrevets: number;
  pbpCount: number;
  lrmCount: number;
  flcCount: number;
  sreCount: number;
  isrCount: number;
  isrList: IsrCert[];
  lepertelCount: number;
  srChallenge: number;
  srChallengeList: SrChallengeEntry[];
  maxDist: number;
  history: Record<string, YearData>;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseMember(id: string, data: any): MemberProfile {
  const regLepote = data.reg_lepote ?? {};
  const regHar    = data.reg_har    ?? {};
  const stats     = data.stats      ?? {};

  let history: Record<string, YearData> = {};
  try {
    if (stats.history_raw) {
      const decoded = JSON.parse(stats.history_raw);
      const raw = decoded.history ?? decoded;
      Object.entries(raw).forEach(([year, val]: [string, any]) => {
        const events: BrevetEvent[] = (val.events ?? []).map((e: any) => ({
          n:   e.n  ?? '',
          d:   parseFloat(e.d  ?? '0') || 0,
          t:   e.t  ?? '',
          as:  parseFloat(e.as ?? '0') || 0,
          dt:  e.dt ?? '',
          og:  e.og ?? '',
          acp: e.acp ?? '',
          har: e.har ?? '',
          mt:  e.mt ?? '',
          rt:  e.rt ?? '',
          rm:  e.rm ?? '',
          ds:  typeof e.ds === 'string' ? e.ds : '',
          rawD: e.d == null ? '' : String(e.d).trim(),
        }));
        history[year] = {
          km:      parseFloat(val.km ?? '0') || 0,
          brevets: events.length,
          events,
        };
      });
    }
  } catch { history = {}; }

  const insVal = regLepote.insurance?.toString().trim() ?? '';

  return {
    id,
    firstName:      data.name_el    ?? '',
    lastName:       data.surname_el ?? '',
    firstNameEn:    data.name_en    ?? '',
    lastNameEn:     data.surname_en ?? '',
    fatherNameEl:   data.father_name_el ?? '',
    gender:         data.gender ?? 'M',
    lepoteId:       regLepote.id?.toString() ?? '',
    harId:          regHar.id?.toString()    ?? '',
    profileType:    data.profile_type  ?? 'private',
    accountType:    data.account_type  ?? 'user',
    isInsured:      insVal.length > 0,
    insuranceValue: insVal,
    deleted:        data.deleted === true,
    totalKm:        parseFloat(stats.total_km  ?? '0') || 0,
    totalBrevets:   parseInt(stats.total_brm   ?? '0') || 0,
    pbpCount:       parseInt(stats.pbp         ?? '0') || 0,
    lrmCount:       parseInt(stats.lrm         ?? '0') || 0,
    flcCount:       parseInt(stats.flc         ?? '0') || 0,
    sreCount:       parseInt(stats.sre ?? '0') || 0,
    ...parseIsr(stats),
    lepertelCount:  parseInt(stats.lepertel ?? '0') || 0,
    ...parseSrChallenge(stats),
    maxDist:        parseInt(stats.max_dist    ?? '0') || 0,
    history,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
