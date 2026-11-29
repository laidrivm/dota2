/**
 * A team's value in percentage points (cm-model, *A team is valued in
 * percentage points* and *A player's signatures and rank weigh their slot*),
 * over a small hand-built snapshot so every expected number is arithmetic.
 */
import { describe, expect, test } from "bun:test";
import type { Role } from "../../types.ts";
import {
	bundle,
	everywhere,
	hero,
	nobody,
	PHASES,
	team,
} from "./engine.fixture.ts";
import {
	cmPhase,
	evaluate,
	OFF_ROLE_META,
	ownParts,
	type Player,
	rankWeight,
	SIGNATURE_BONUS,
	SPECIALIST_HEROES,
	teamValue,
} from "./value.ts";

// spec: cm-model/valuing-a-team
test("an empty draft is worth exactly 0 to both teams", () => {
	const b = bundle([hero(1, everywhere)]);
	expect(teamValue(b, team(), []).total).toBe(0);
	expect(evaluate(b, team(), team({ side: "dire" }))).toBe(0);
});

// spec: cm-model/valuing-a-team
test("a team's picks 1, 2, 4 and 5 read the p1, p2, p2 and last deltas", () => {
	expect([0, 1, 2, 3, 4].map(cmPhase)).toEqual([
		"p1",
		"p2",
		"p2",
		"p2",
		"last",
	]);
	const heroes = [1, 2, 3, 4, 5].map((id) =>
		hero(id, everywhere, { phase: PHASES }),
	);
	const slots = heroes.map((h, i) => ({
		hero: h.id,
		position: (i + 1) as Role,
		player: null,
	}));
	const { parts } = teamValue(bundle(heroes), team({ slots }), []);
	expect(parts.phase).toBeCloseTo(0.1 + 0.2 + 0.2 + 0.2 + 0.4, 10);
	// No player holds these slots, so no signature lifts them.
	expect(parts.comfort).toBe(0);
});

describe("rank weight", () => {
	const ranked = (...ranks: (number | null)[]) =>
		ranks.map((rank) => ({ rank, signatures: [] }));

	// spec: cm-model/a-signature-hero-outranks-an-equal-one
	test("rank 6 in a team of mean 5 weighs 1.1, and a signature adds 3.3", () => {
		const players = ranked(6, 4, 5, 5, 5);
		expect(rankWeight(players[0] ?? nobody, players)).toBeCloseTo(1.1, 10);
		const signer = { rank: 6, signatures: [1] };
		const b = bundle([hero(1, everywhere), hero(2, everywhere)]);
		const value = (id: number) =>
			teamValue(
				b,
				team({
					players: [signer, ...players.slice(1)],
					slots: [{ hero: id, position: 5, player: signer }],
				}),
				[],
			).total;
		expect(value(1) - value(2)).toBeCloseTo(SIGNATURE_BONUS * 1.1, 10);
		expect(value(1) - value(2)).toBeCloseTo(3.3, 10);
	});

	// spec: cm-model/a-signature-hero-outranks-an-equal-one
	test("the weight is clamped to 1.25 above and 0.75 below", () => {
		const high = ranked(8, 3, 1, 1, 2);
		expect(rankWeight(high[0] ?? nobody, high)).toBe(1.25);
		const low = ranked(1, 8, 8, 8, 5);
		expect(rankWeight(low[0] ?? nobody, low)).toBe(0.75);
	});

	test("an unknown rank weighs 1, and the mean is over known ranks only", () => {
		const players = ranked(null, 6, 4, null, null);
		expect(rankWeight(players[0] ?? nobody, players)).toBe(1);
		expect(rankWeight(players[1] ?? nobody, players)).toBeCloseTo(1.1, 10);
		expect(rankWeight(null, players)).toBe(1);
		// A ranked player against a team with no known rank weighs 1, not NaN.
		expect(rankWeight({ rank: 7, signatures: [] }, ranked(null, null))).toBe(1);
	});
});

test("meta is weighted by rank, and off-role costs 10", () => {
	const b = bundle([hero(1, { "1": 2.0 })]);
	const player = { rank: 8, signatures: [] };
	const players = [player, { rank: 6, signatures: [] }, nobody, nobody, nobody];
	const at = (position: Role) =>
		teamValue(b, team({ players, slots: [{ hero: 1, position, player }] }), [])
			.parts.meta;
	expect(at(1)).toBeCloseTo(2.0 * 1.1, 10);
	expect(at(3)).toBeCloseTo(-10 * 1.1, 10);
});

test("a synergy pair is counted once, and the side delta per hero", () => {
	const heroes = [1, 2, 3].map((id) =>
		hero(id, everywhere, { side: { radiant: 0.5, dire: -0.5 } }),
	);
	const b = bundle(heroes, {
		synergies: { "1": { "2": 1.5, "3": 0 }, "2": { "1": 1.5 } },
	});
	const slots = [1, 2, 3].map((id, i) => ({
		hero: id,
		position: (i + 1) as Role,
		player: null,
	}));
	const { parts } = teamValue(b, team({ slots }), []);
	expect(parts.synergy).toBe(1.5);
	// Two picks hold one pair: neither the pair twice nor a hero with itself.
	expect(
		teamValue(b, team({ slots: slots.slice(0, 2) }), []).parts.synergy,
	).toBe(1.5);
	expect(parts.side).toBeCloseTo(1.5, 10);
});

test("matchups read the enemy's assigned position, and the evaluation is the difference", () => {
	const b = bundle([hero(1, everywhere), hero(2, everywhere)], {
		matchups: { "1": { "2": 2 }, "2": { "1": -2 } },
	});
	const ours = team({ slots: [{ hero: 1, position: 2, player: null }] });
	const theirs = team({
		side: "dire",
		slots: [{ hero: 2, position: 2, player: null }],
	});
	// Mid against mid weighs 1.75 of a mean 1.75: the advantage as it stands.
	expect(teamValue(b, ours, theirs.slots).parts.matchups).toBeCloseTo(2, 10);
	expect(evaluate(b, ours, theirs)).toBeCloseTo(4, 10);
});

test("a share of exactly 0.05 is playable, and just under it is off-role", () => {
	const b = bundle([
		hero(
			1,
			{ "1": 1 },
			{ positions: { "1": { share: 0.05, meta: 1, sufficient: true } } },
		),
		hero(
			2,
			{ "1": 1 },
			{ positions: { "1": { share: 0.049, meta: 1, sufficient: true } } },
		),
	]);
	const metaOf = (id: number) =>
		teamValue(b, team({ slots: [{ hero: id, position: 1, player: null }] }), [])
			.parts.meta;
	expect(metaOf(1)).toBe(1);
	expect(metaOf(2)).toBe(-10);
});

test("a hero the snapshot no longer carries adds nothing, on either side", () => {
	const b = bundle([hero(1, everywhere)], {
		matchups: { "1": { "9": 3 } },
	});
	const lost = [{ hero: 9, position: 1 as Role, player: null }];
	expect(teamValue(b, team({ slots: lost }), []).total).toBe(0);
	const ours = team({ slots: [{ hero: 1, position: 1, player: null }] });
	expect(teamValue(b, ours, lost).parts.matchups).toBe(0);
});

test("a pick after a lost hero still reads its own phase", () => {
	const b = bundle([hero(1, everywhere, { phase: PHASES })]);
	const slots = [9, 1].map((id, i) => ({
		hero: id,
		position: (i + 1) as Role,
		player: null,
	}));
	// Hero 1 is the team's second pick: p2, not the p1 of the first found.
	expect(teamValue(b, team({ slots }), []).parts.phase).toBe(PHASES.p2);
});

test("a position played but too thin to judge is neutral, and one never played is off-role", () => {
	const thin = hero(
		1,
		{ "1": 1 },
		{
			positions: {
				"1": { share: 0.6, meta: 2, sufficient: true },
				"3": { share: 0.4, meta: 0, sufficient: false },
			},
		},
	);
	const metaAt = (position: Role) =>
		teamValue(
			bundle([thin]),
			team({ slots: [{ hero: 1, position, player: null }] }),
			[],
		).parts.meta;
	expect(metaAt(1)).toBe(2);
	expect(metaAt(3)).toBe(0);
	expect(metaAt(5)).toBe(-10);
});

test("a hero's own parts are its slot and its synergy with each teammate, never itself", () => {
	const b = bundle([hero(1, { "1": 2 }), hero(2, { "2": 0 })], {
		synergies: { "1": { "1": 9, "2": 0.5 }, "2": { "1": 0.5 } },
	});
	const slots = [
		{ hero: 1, position: 1 as Role, player: null },
		{ hero: 2, position: 2 as Role, player: null },
	];
	expect(ownParts(b, team({ slots }), [], 1)).toMatchObject({
		meta: 2,
		synergy: 0.5,
	});
	// A hero the team does not hold brings it nothing.
	expect(ownParts(b, team({ slots }), [], 7)).toEqual({
		meta: 0,
		comfort: 0,
		side: 0,
		phase: 0,
		synergy: 0,
		matchups: 0,
	});
});

test("a specialist hero keeps its meta only for a team that lists a player on it", () => {
	const meepo = hero(82, { "2": 20 });
	const metaFor = (players: Player[]) =>
		teamValue(
			bundle([meepo]),
			team({ players, slots: [{ hero: 82, position: 2, player: null }] }),
			[],
		).parts.meta;
	const listing = (signatures: number[]): Player => ({
		rank: null,
		signatures,
	});
	// A team nobody looked up may still pick it.
	expect(metaFor([nobody, nobody])).toBe(20);
	// A team whose pools are known and leave it out cannot.
	expect(metaFor([listing([1]), nobody])).toBe(OFF_ROLE_META);
	// One player listing it is enough, whichever slot they hold.
	expect(metaFor([listing([1]), listing([82])])).toBe(20);
	expect(SPECIALIST_HEROES.has(1)).toBe(false);
});
