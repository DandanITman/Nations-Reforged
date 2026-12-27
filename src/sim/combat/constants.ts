// Combat tuning (docs/TECH.md section 15). Numbers named in the doc keep its values; the rest are
// timing and feel constants for animation and movement.

export const DEG = Math.PI / 180;
export const GRAVITY = 9.81;

// ---- Targets and engagement (15.2) ----
/** Seconds between target checks per squad. */
export const RETARGET_INTERVAL = 0.5;
/** Aggressive melee acquisition range in meters. */
export const MELEE_ACQUIRE = 40;
/** Defensive acquisition range in meters. */
export const DEFENSIVE_ACQUIRE = 15;
/** An auto target is kept until it is this much past the acquisition range. */
export const ACQUIRE_KEEP = 1.25;
/** Seconds a squad remembers who attacked it. */
export const ATTACKED_MEMORY = 5;
/** An idle squad on Aggressive or Defensive helps a friend who fights or is shot at this near (m, block to block). */
export const HELP_REACH = 35;
/** Melee squads answer an attacker this far away at most (aggressive and defensive). */
export const ATTACKER_REACH = 80;
/**
 * Attack move (play-test round 1): a sweep drops a target that gets this many times past the scan
 * reach (it must stay above ATTACKER_REACH for melee, or the chase flips between fighting and marching).
 */
export const SWEEP_LEASH = 1.25;
/** Seconds an attack move ignores a target it cannot reach or chased too far. */
export const SWEEP_SKIP = 15;
/**
 * An attack move gives up a chase this far (m) from where the fight began, unless in contact (play-test
 * round 9: was 80, like a guard's leash now). It must stay above MELEE_ACQUIRE, so melee reaches a pick.
 */
export const SWEEP_CHASE = 50;
/** An attack move this close to its goal counts as arrived. */
export const SWEEP_ARRIVE = 2;
/** Approach paths refresh this often, or when the goal moved this far. */
export const REPATH_INTERVAL = 1;
export const REPATH_MOVE = 5;
/** Paths shorter than this to the goal count as arrived. */
export const ARRIVE_GOAL = 1;
/** Soldiers pair into duels within reach plus this. */
export const PAIR_SLACK = 0.6;
/**
 * A soldier may be the foe of this many enemies at once (flanked). Play-test round 10: was 2; three men
 * round one enemy (attack slots) kill an isolated man fast instead of waiting in line.
 */
export const MAX_ATTACKERS = 3;
/**
 * Play-test round 15 (swarm, "a full army took forever to kill 1 unit"): an enemy who is one of SWARM_MEN
 * or fewer men of his side within SWARM_ALONE (m, squad edge to edge) of his squad (a lone man, a
 * remnant on its own) has SWARM_ATTACKERS attack slots, so a big force rings him and he dies in a few
 * seconds instead of three men taking turns on him while thirty watch. Generals and heroes keep
 * MAX_ATTACKERS (their own toughness and guard rules), and so does a remnant inside a battle line. A
 * fight of even squads only comes to it at its very end: the winners seldom have three men to each loser.
 */
export const SWARM_MEN = 3;
export const SWARM_ALONE = 10;
export const SWARM_ATTACKERS = 10;
/**
 * Gang-up (play-test round 10): a soldier picking a foe in reach counts an enemy who already fights as
 * this much nearer (m), so men close on the man already in trouble.
 */
export const GANG_PULL = 1;
/**
 * A soldier with no foe in reach, of a melee squad in contact (enemy squad within SEEK_GAP, edge to edge),
 * walks to the nearest enemy within SEEK_RANGE (m) who has a free attack slot, instead of standing in
 * his slot behind his friends. He picks again every SEEK_TICKS ticks, so a man whose pick filled up
 * takes the next one at once. Engaged men go for the fighting first (GANG_PULL).
 */
export const SEEK_RANGE = 8;
export const SEEK_GAP = 6;
export const SEEK_TICKS = 6;
/**
 * Play-test round 15 (swarm): men of a squad that holds its place (Stand Ground, Set Spears) still step
 * out to a swarm target (SWARM_MEN) within this many meters of them, then go back to their slots. The
 * squad itself does not move.
 */
export const SWARM_LEASH = 6;
/**
 * A front-rank man of a set squad (Set Spears) who stepped out to a swarm target (and any duel that led to) walks
 * back to his slot before he sets his spear again: he braces once within SPEARS_HOME (m) of it, or
 * SPEARS_HOME_MAX s after he was last out (a slot he cannot reach), so the set front closes up again.
 */
export const SPEARS_HOME = 0.3;
export const SPEARS_HOME_MAX = 8;
/** Duellists stand this times the longer reach apart. */
export const DUEL_SPACING = 0.8;
/** A duel breaks when the pair drifts this far past pairing distance. */
export const DUEL_BREAK = 1.2;
/** Engaged squads' anchors creep toward the enemy at this speed (m/s). */
export const CREEP_SPEED = 0.2;
/**
 * Ranged squads under an attack order (play-test round 12: no shuffling to and fro). Out of range,
 * the squad walks toward a spot where the gap to the nearest man of its target is RANGED_APPROACH of
 * its range, and stops as soon as the gap is RANGED_STOP of it. Standing, it walks on again only
 * when the gap grows past RANGED_SLIP of its range and it has stood RANGED_SETTLE seconds (time for
 * a volley), or at once when the target is out of range. The band between STOP and SLIP is the dead
 * band: a target that shifts a few meters does not move the squad.
 */
export const RANGED_APPROACH = 0.78;
export const RANGED_STOP = 0.86;
export const RANGED_SLIP = 0.96;
export const RANGED_SETTLE = 4;
/** Ranged squads only turn to face their target when it is this far off their front. */
export const FACE_SLACK = 12 * DEG;
/**
 * Skirmishers back away from a melee enemy coming at them inside this range, this far (play-test
 * round 12: was 25 and 30 m, and any melee enemy nearby set it off, so archers ran from a fight their
 * own spears had in hand and walked back again).
 */
export const SKIRMISH_RANGE = 18;
export const SKIRMISH_RETREAT = 14;
/** After a back-off a squad under an attack order stands and shoots this long before it walks in again (s). */
export const SKIRMISH_HOLD = 8;
/**
 * No kiting (play-test round 4): a skirmisher backs away at most once in this many seconds, and not
 * at all from a melee enemy already closer than SKIRMISH_CLOSE (m): then it stands and fights.
 */
export const SKIRMISH_COOLDOWN = 60;
export const SKIRMISH_CLOSE = 10;
/** Bullets and round shot keep this clearance from friends over this share of the line. */
export const LOF_SHARE = 0.7;
export const LOF_CLEARANCE = 1.5;
/** A shooter whose line is blocked tries again after this long. */
export const LOF_RETRY = 0.5;
/** After a move or stop order a squad does not answer melee for this long (it pulls out). */
export const DISENGAGE_TIME = 2.5;
/**
 * Play-test round 18 (combat): a new attack order in the middle of a melee. The squad lets go of the men it
 * fights and goes for the ordered squad alone for GO_FOR_TIME s and the time it takes to run there, or until GO_FOR_SHARE of its men
 * fight that squad. It charges only when that squad is at least GO_FOR_CHARGE m away.
 */
export const GO_FOR_TIME = 6;
export const GO_FOR_SHARE = 1 / 3;
export const GO_FOR_CHARGE = 14;
/**
 * Retreat pin (play-test round 10, pin.ts): a melee squad that pursues a retreating squad and reaches it
 * (edge gap under PIN_CONTACT m) rolls once per PIN_RETRY s to catch it: PIN_MOUNTED for horse and
 * chariots, PIN_FOOT for men on foot. A caught squad stands and fights back for PIN_HOLD s, then runs
 * on, and cannot be caught again for PIN_COOLDOWN s from the catch. Most retreats still get away.
 */
export const PIN_CONTACT = 1.5;
export const PIN_RETRY = 8;
export const PIN_MOUNTED = 0.3;
export const PIN_FOOT = 0.15;
export const PIN_HOLD = 3.5;
export const PIN_COOLDOWN = 20;
/**
 * Path search nodes combat may expand per tick (approach and siege goals). A search starts only while
 * some are left; the rest wait for the next tick, so a burst of long searches (goals behind enemy
 * walls, which expand every reachable cell) spreads out instead of stalling one tick.
 */
export const SEARCH_BUDGET = 30000;
/** A search whose path ends further than this from its goal (m) did not get there (goal walled off). */
export const LOST_SLACK = 1.5;

// ---- Melee (15.3) ----
/** Seconds from a swing's start to the blow landing, and the whole swing clip. */
export const SWING_HIT = 0.45;
export const SWING_DUR = 0.8;
/** First swing after pairing: a random delay, plus this for the shorter weapon. */
export const FIRST_SWING_MIN = 0.2;
export const FIRST_SWING_MAX = 0.8;
export const SHORT_REACH_DELAY = 0.5;
/** Round 18: a man whose foe just fell and who has the next one in reach swings after FIRST_SWING_MIN to this. */
export const FOLLOW_MAX = 0.5;
export const BLOCK_DUR = 0.5;
export const HIT_DUR = 0.4;
/** Shields cover this half-angle of a soldier's front (melee and ranged). */
export const SHIELD_ARC = 70 * DEG;
/** Missiles from within this half-angle (past SHIELD_ARC) come at the shield side: a large shield covers some (SHIELD_RANGED.flank). */
export const SHIELD_FLANK_ARC = 115 * DEG;
/** Melee bonus when the defender faces more than this away from the attacker. */
export const BEHIND_ANGLE = 90 * DEG;
/**
 * Riders strike down at men on foot (play-test round 4): land chance bonus of a mounted attacker on a
 * man on foot, except on spears and pikes (weapons that brace), who meet horses point first.
 */
export const MOUNTED_EDGE = 0.15;
/**
 * Round 10b (B9): land chance a spear or pike on foot loses against foot without one. A long shaft is
 * made for riders and a spear wall; a sword or axe that gets inside it does better. Cavalry is untouched.
 */
export const SPEAR_FOOT_EDGE = 0.2;
/** Ranged hit chance multiplier on a mounted target (horse and rider are a bigger mark). */
export const MOUNTED_SIZE = 1.25;

// ---- Ranged (15.2, 15.3) ----
export const AIM_BOW = 1.0;
export const AIM_GUN = 1.4;
export const AIM_CANNON = 1.6;
/** The next rank fires over the kneeling front, then both reload. */
export const VOLLEY_JITTER = 0.1;
export const VOLLEY_RANK_GAP = 1.25;
/** Wait for stragglers near the end of their reload, never for a whole other cycle. */
export const VOLLEY_WAIT = 1.5;
/** The `fire` action shows this long before reloading starts. */
export const FIRE_HOLD = 0.3;
/** Fresh archers start shooting spread over this many seconds. */
export const FIRST_SHOT_SPREAD = 1.5;
/** Misses land this far from the target soldier. */
export const MISS_MIN = 1;
export const MISS_MAX = 3.5;
/** Launch heights above the ground. */
export const LAUNCH_Y_FOOT = 1.45;
export const LAUNCH_Y_MOUNTED = 2.35;
export const LAUNCH_Y_GUN = 1.0;
/** Aim heights on a target soldier (chest). */
export const TARGET_Y_FOOT = 1.2;
export const TARGET_Y_MOUNTED = 1.9;
/** Guns fire only when laid within this angle of the target. */
export const GUN_LAY = 4 * DEG;
/** Muzzle distance in front of the gun's centre, for a piece without a GUN_MUZZLE entry. */
export const MUZZLE = 1.4;

// ---- Round shot and canister (15.5) ----
export const SHOT_SKIP_KEEP = 0.7;
export const SHOT_MAX_SKIPS = 3;
export const SHOT_MIN_SPEED = 20;
/** Vertical speed kept at a skip, and the least a skip leaves (long flat hops). */
export const SHOT_BOUNCE_VY = 0.3;
export const SHOT_BOUNCE_MIN_VY = 1.6;
/** Round shot hits men while lower than this above the ground. */
export const SHOT_LOW = 2;
export const SHOT_HIT_R = 0.6;
export const SHOT_MAN_LOSS = 0.15;
/**
 * Play-test round 8: after its last skip the ball rolls on along the ground, slowing at SHOT_ROLL_DECEL
 * (m/s per second) and losing SHOT_ROLL_LOSS of its speed per man, until it is slower than
 * SHOT_ROLL_STOP. While faster than SHOT_ROLL_HURT a ball that hit and has not struck yet strikes the
 * first enemy man in its way for half its damage (round 13, projectiles.ts shotStrike). It no longer
 * hurts structures.
 */
export const SHOT_ROLL_DECEL = 30;
export const SHOT_ROLL_STOP = 1.5;
export const SHOT_ROLL_HURT = 5;
export const SHOT_ROLL_LOSS = 0.3;
/** Canister (play-test round 8: a deadly cone up close): half-angle and hit chance at the muzzle (the UI label). */
export const CANISTER_HALF = 14 * DEG;
export const CANISTER_P = 0.8;

// ---- Charges (15.4) ----
export const CHARGE_RANGE = 30;
export const CHARGE_BURST = 8;
/** A charge that has not hit home after this much more than its run-in time ends (blocked or dodged). */
export const CHARGE_SLACK = 1.6;
export const CHARGE_GRACE = 2;
/**
 * Chance a man knocked over by an unbraced charge is killed outright: by a lance, by another horse or
 * chariot charge (play-test round 4: was 0.15 like foot), and by men on foot. Play-test round 13: a kill
 * is one man's HP off his squad's pool (damage.ts killSoldier).
 */
export const CHARGE_KILL_LANCE = 0.5;
export const CHARGE_KILL_MOUNTED = 0.3;
export const CHARGE_KILL_FOOT = 0.15;
export const BRACE_MIN = 0.5;
export const BRACE_THREAT = 20;
export const BRACE_ARC = 60 * DEG;
/** Bracing squads hold still (no auto advance) while a charger is this close in front. */
export const BRACE_HOLD = 30;
/** Contact range of a charger: this plus how much wider than a man it is. */
export const IMPACT_R = 1.5;
export const MAN_RADIUS = 0.3;
/** Late chargers of a squad still get their impact this long after the first one. */
export const IMPACT_WINDOW = 1;
export const KNOCKDOWN_DUR = 2.5;

// ---- Suppression and fatigue (15.6) ----
export const SUPPRESS_BULLET = 0.04;
export const SUPPRESS_SHOT = 0.15;
export const SUPPRESS_ARROW = 0.01;
export const SUPPRESS_R_SMALL = 3;
export const SUPPRESS_R_SHOT = 6;
export const SUPPRESS_DECAY = 0.1;
export const FATIGUE_WALK = 0.004;
/** Walking alone never tires a soldier past this. */
export const FATIGUE_WALK_CAP = 0.25;
export const FATIGUE_RUN = 0.02;
export const FATIGUE_MELEE = 0.03;
export const FATIGUE_REST = 0.04;

// ---- Veterancy (15.7) ----
export const RANK_KILLS: readonly number[] = [10, 25, 50];

// ---- Death push forces (15.7) ----
export const FORCE_MELEE = 0.3;
export const FORCE_ARROW = 0.2;
export const FORCE_BULLET = 0.4;
export const FORCE_SHOT = 1;
export const FORCE_CANISTER = 0.6;
export const FORCE_CHARGE = 0.8;

// ---- Sieges (TECH 23.2) ----
/** Siege stones and fire pots fly a fixed lob: launch angle above the horizontal (high arcs). */
export const STONE_ANGLE = 42 * DEG;
export const FIREPOT_ANGLE = 48 * DEG;
/** Push force of splash deaths, and of a bolt. */
export const FORCE_STONE = 0.9;
export const FORCE_FIRE = 0.35;
export const FORCE_BOLT = 0.5;
export const FORCE_SLING = 0.2;
/** A bolt that strikes its man flies on to at most this many men in all, along this much more line (m). */
export const BOLT_MEN = 2;
export const BOLT_PASS = 3;
/** Second man of a bolt: lateral reach from the line (m) beyond his body radius. */
export const BOLT_LANE = 0.35;
/** Structure-aimed shots scatter with a standard deviation of (1 - accuracy) x (SCATTER_K x distance + 1) m. */
export const SCATTER_K = 0.05;
/** Ram crews work under a roof: arrows, sling stones and bullets glance off with this chance, whatever their pierce (tables.ts shotOn). */
export const ROOF_BLOCK = 0.85;
/** Ranged squads under an attackBuilding order shoot enemy squads this close to the structure (m). */
export const SIEGE_GUARD = 30;
/** Rams: the head stops this far from the structure, and batters within RAM_CONTACT (m). */
export const RAM_GAP = 0.4;
/** Two rams at one gate stand this far either side of its middle; more wait this far behind them (m). */
export const RAM_LANE = 1.45;
export const RAM_QUEUE = 7;
export const RAM_CONTACT = 1.5;
/** Ladders: the foot stops this far from the wall, and stands within LADDER_CONTACT (m). */
export const LADDER_GAP = 0.6;
export const LADDER_CONTACT = 2;
/** Seconds to raise a siege ladder against a wall (TECH 23.2). */
export const LADDER_RAISE = 5;
/** Rams and ladders must point within this angle of the structure to batter or raise (rad). */
export const SIEGE_AIM = 25 * DEG;
/** A raised ladder falls when its foot moved this far (m). */
export const LADDER_SHIFT = 0.75;
/** A squad's anchor is at its siege goal within this distance (m): contact standoffs are tight. */
export const SIEGE_ARRIVE = 0.3;
/** Engines stop at this share of their range from the structure when they had to move in. */
export const SIEGE_APPROACH = 0.85;
/** An engine within this share of its range counts as in range (no approach needed). */
export const SIEGE_IN_RANGE = 0.97;
/** A ladder crew ordered at a gate or tower looks for an enemy wall piece within this distance of it (m). */
export const LADDER_SEARCH = 40;

// ---- Structures that shoot (TECH 23.2) ----
/** Seconds between target scans per shooting structure. */
export const STRUCTURE_SCAN = 0.5;
/** Shooting heights (m) above the ground: Town Hall roof and standalone forts; towers use fort.height. */
export const TOWN_HALL_TOP = 8;
export const FORT_TOP = 7;
/** Rush guard (GDD 13.4): a capital Town Hall shoots this many times its arrows per volley until CAPTURE.rushGuard. */
export const RUSH_GUARD_MULT = 3;
/** Shot interval jitter: each gap is the even share of the period times [1 - J, 1 + J]. */
export const STRUCTURE_JITTER = 0.15;
/** Seconds between the arrows of one Town Hall volley (the volley is a quick burst). */
export const TOWN_HALL_VOLLEY_GAP = 0.1;
/** How far apart (m) the arrows of a Town Hall volley leave the roof. */
export const TOWN_HALL_ROOF_SPREAD = 3;

// ---- Squad HP pool and percentage hits (play-test round 13) ----
/** Melee damage multiplier of a blow from outside the victim's shield arc, and from behind him. */
export const FLANK_BONUS = 1.2;
export const REAR_BONUS = 1.5;
/** Range falloff of a missile's hit chance: 1 at point blank down to 1 - FALLOFF at full range. */
export const FALLOFF = 0.46;
/** A hit missile whose man died in flight strikes the living man of his squad nearest its point, within this (m). */
export const SHOT_REDIRECT = 2;
/** Round shot: a hit on a squad splashes SHOT_SPLASH_SHARE of its damage onto other enemy squads within SHOT_SPLASH (m). */
export const SHOT_SPLASH = 3;
export const SHOT_SPLASH_SHARE = 0.5;
/** Round shot that hits: the aim point's error (m, standard deviation) around the target's centre. */
export const SHOT_AIM_SD = 0.6;
/** Round shot that misses: lands at least this far (m) beyond the edge of the target, to its side. */
export const SHOT_MISS_GAP = 2.5;
/** Canister: HP per enemy man in the cone, times (1 - d / canisterRange). */
export const CANISTER_DAMAGE = 42;
/** A bolt that goes through its man does this share of its damage to the next. */
export const BOLT_ONWARD = 0.6;

/**
 * Round 13 pool: armour and shields take this share of what the old kill and wound tables gave them
 * against a melee blow, so heavy blocks do not grind on for minutes (equal-price melee 30 to 45 s).
 */
export const MELEE_DEFENCE = 0.6;
