/**
 * The CM page's own state: the setup a captain enters, both rosters, and the
 * heroes entered at each step of the draft order; persistence comes next.
 * A reducer, so every edit is a value in, a value out, and a test is a list
 * of actions.
 */
import type { HeroId, Role, Side } from "../../types.ts";
import type { DraftState } from "../engine/draft.ts";
import {
	ORDER,
	type PickOrder,
	type StepAction,
	stepAt,
	type Team,
} from "../engine/order.ts";

export type { PickOrder, Team };
/** Herald (1) to Immortal (8). */
export type RankTier = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** Medal names by tier: `RANK_NAMES[tier - 1]`. */
export const RANK_NAMES =
	"Herald Guardian Crusader Archon Legend Ancient Divine Immortal".split(" ");

/** cm-draft: *Rosters describe both teams*. */
export const SIGNATURE_LIMIT = 10;
export const NICKNAME_MAX = 24;

export interface Player {
	nickname: string;
	position: Role | null;
	rank: RankTier | null;
	signatures: HeroId[];
}

export interface CmSession {
	v: 1;
	side: Side | null;
	pickOrder: PickOrder | null;
	ours: Player[];
	theirs: Player[];
	/** The hero entered at each step so far, `steps[0]` being step 1's. */
	steps: HeroId[];
}

const player = (prefix: string, index: number): Player => ({
	nickname: `${prefix} ${index + 1}`,
	position: null,
	rank: null,
	signatures: [],
});

export const emptySession = (): CmSession => ({
	v: 1,
	side: null,
	pickOrder: null,
	ours: [0, 1, 2, 3, 4].map((i) => player("Player", i)),
	theirs: [0, 1, 2, 3, 4].map((i) => player("Enemy", i)),
	steps: [],
});

export type CmAction =
	| { type: "side"; side: Side }
	| { type: "pickOrder"; pickOrder: PickOrder }
	| { type: "nickname"; team: Team; index: number; name: string }
	| { type: "position"; team: Team; index: number; position: Role | null }
	| { type: "rank"; team: Team; index: number; rank: RankTier | null }
	| { type: "addSignature"; team: Team; index: number; hero: HeroId }
	| { type: "removeSignature"; team: Team; index: number; hero: HeroId }
	| {
			type: "import";
			team: Team;
			index: number;
			nickname: string | null;
			rank: RankTier | null;
			signatures: HeroId[];
	  }
	| { type: "enter"; hero: HeroId }
	| { type: "undo" }
	| { type: "reset" }
	| { type: "swap" };

/** The engine's view of the session, once the setup gives one. */
export const draftState = (session: CmSession): DraftState | null =>
	session.side === null || session.pickOrder === null
		? null
		: { ...session, side: session.side, pickOrder: session.pickOrder };

/** The step a hero was entered at (1-based), or `null` while it is free. */
export const takenAt = (session: CmSession, hero: HeroId): number | null => {
	const index = session.steps.indexOf(hero);
	return index === -1 ? null : index + 1;
};

/** The step being entered, `null` before setup is done and after step 24. */
export function stepInProgress(
	session: CmSession,
): { step: number; action: StepAction; team: Team } | null {
	if (session.side === null || session.pickOrder === null) return null;
	const at = stepAt(session.steps.length, session.pickOrder);
	return at && { step: session.steps.length + 1, ...at };
}

/** A whole number 1 to `max`: a position (5) or a rank tier (8). */
const isTier = (value: unknown, max: 5 | 8) =>
	Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;

/** `session` with player `index` of `team` replaced by `edit` of it. */
function editPlayer(
	session: CmSession,
	team: Team,
	index: number,
	edit: (player: Player) => Player,
): CmSession {
	const roster = session[team];
	const current = roster[index];
	if (current === undefined) return session;
	const next = edit(current);
	if (next === current) return session;
	return { ...session, [team]: roster.map((p, i) => (i === index ? next : p)) };
}

export function reduce(session: CmSession, action: CmAction): CmSession {
	switch (action.type) {
		// The setup decides whose every entered step is, so it is fixed from
		// step 1 on; undoing back to no step frees it again.
		case "side":
			if (session.steps.length > 0) return session;
			return { ...session, side: action.side };
		case "pickOrder":
			if (session.steps.length > 0) return session;
			return { ...session, pickOrder: action.pickOrder };
		case "enter":
			if (stepInProgress(session) === null) return session;
			if (takenAt(session, action.hero) !== null) return session;
			return { ...session, steps: [...session.steps, action.hero] };
		case "undo":
			if (session.steps.length === 0) return session;
			return { ...session, steps: session.steps.slice(0, -1) };
		// The captain's team and the setup outlive a draft; the enemy is the
		// next game's, so what was entered for them goes with the steps.
		case "reset": {
			const theirs = emptySession().theirs;
			if (
				session.steps.length === 0 &&
				JSON.stringify(session.theirs) === JSON.stringify(theirs)
			)
				return session;
			return { ...session, steps: [], theirs };
		}
		// Rosters entered on the wrong side change places; the steps keep
		// whose turn each was.
		case "swap":
			return { ...session, ours: session.theirs, theirs: session.ours };
		case "nickname": {
			const name = action.name.trim();
			if (name === "" || name.length > NICKNAME_MAX) return session;
			return editPlayer(session, action.team, action.index, (p) => ({
				...p,
				nickname: name,
			}));
		}
		case "position": {
			const { team, index, position } = action;
			if (position !== null && !isTier(position, 5)) return session;
			if (session[team][index] === undefined) return session;
			// A position held twice moves: the earlier holder becomes unknown, so
			// the team's known positions stay distinct at every step.
			const roster = session[team].map((p, i) =>
				i === index
					? { ...p, position }
					: position !== null && p.position === position
						? { ...p, position: null }
						: p,
			);
			return { ...session, [team]: roster };
		}
		case "rank":
			if (action.rank !== null && !isTier(action.rank, 8)) return session;
			return editPlayer(session, action.team, action.index, (p) => ({
				...p,
				rank: action.rank,
			}));
		case "addSignature":
			return editPlayer(session, action.team, action.index, (p) =>
				p.signatures.includes(action.hero) ||
				p.signatures.length >= SIGNATURE_LIMIT
					? p
					: { ...p, signatures: [...p.signatures, action.hero] },
			);
		// A profile read from OpenDota: what it says replaces what was typed,
		// and what it leaves out (a hidden medal, say) stays as it was.
		case "import": {
			const name = action.nickname?.trim() ?? "";
			const rank =
				action.rank !== null && isTier(action.rank, 8) ? action.rank : null;
			const signatures = [...new Set(action.signatures)]
				.filter((hero) => Number.isInteger(hero))
				.slice(0, SIGNATURE_LIMIT);
			return editPlayer(session, action.team, action.index, (p) => ({
				...p,
				nickname:
					name !== "" && name.length <= NICKNAME_MAX ? name : p.nickname,
				rank: rank ?? p.rank,
				signatures: signatures.length > 0 ? signatures : p.signatures,
			}));
		}
		case "removeSignature":
			return editPlayer(session, action.team, action.index, (p) => ({
				...p,
				signatures: p.signatures.filter((hero) => hero !== action.hero),
			}));
	}
}

/** Whether `roster` holds each of the five positions exactly once. */
export const positionsComplete = (roster: Player[]): boolean =>
	[1, 2, 3, 4, 5].every(
		(role) => roster.filter((p) => p.position === role).length === 1,
	);

const isPlayer = (value: unknown): value is Player => {
	if (typeof value !== "object" || value === null) return false;
	const p = value as Record<string, unknown>;
	return (
		typeof p.nickname === "string" &&
		p.nickname.trim() !== "" &&
		p.nickname.length <= NICKNAME_MAX &&
		(p.position === null || isTier(p.position, 5)) &&
		(p.rank === null || isTier(p.rank, 8)) &&
		Array.isArray(p.signatures) &&
		p.signatures.length <= SIGNATURE_LIMIT &&
		p.signatures.every((hero) => Number.isInteger(hero))
	);
};

/** Distinct heroes, no more than the order has steps, and none before setup. */
const isSteps = (value: unknown, setUp: boolean): value is HeroId[] =>
	Array.isArray(value) &&
	value.length <= ORDER.length &&
	(setUp || value.length === 0) &&
	value.every((hero) => Number.isInteger(hero)) &&
	new Set(value).size === value.length;

const isRoster = (value: unknown): value is Player[] =>
	Array.isArray(value) && value.length === 5 && value.every(isPlayer);

/**
 * A stored session read back whole, or an empty one: a copy from another
 * version, or one edited by hand into a shape this code never writes, is not
 * patched field by field.
 */
export function parseSession(stored: unknown): CmSession {
	if (typeof stored !== "object" || stored === null) return emptySession();
	const s = stored as Record<string, unknown>;
	const valid =
		s.v === 1 &&
		(s.side === null || s.side === "radiant" || s.side === "dire") &&
		(s.pickOrder === null ||
			s.pickOrder === "first" ||
			s.pickOrder === "second") &&
		isRoster(s.ours) &&
		isRoster(s.theirs) &&
		isSteps(s.steps, s.side !== null && s.pickOrder !== null);
	return valid ? (stored as CmSession) : emptySession();
}
