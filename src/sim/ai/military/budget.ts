// The military's command budget (docs/TECH.md section 25.2): the AI issues at most its difficulty's
// commands per minute; the military takes its phase's share of them (COMMAND_SHARE: the economy plans
// with the rest). A token bucket that refills at that rate and holds a small burst, so a wave can be
// formed and ordered in one go.

export class CommandBudget {
  private tokens: number;
  private readonly perMinute: number;
  private readonly burstSeconds: number;
  private readonly burstMin: number;
  /** Commands issued so far (tests, debug). */
  issued = 0;

  /** `perMinute`: the AI's whole cap; a burst holds `burstSeconds` of the military's rate (at least `burstMin`). */
  constructor(perMinute: number, burstSeconds: number, burstMin: number) {
    this.perMinute = Math.max(0, perMinute);
    this.burstSeconds = burstSeconds;
    this.burstMin = Math.max(1, burstMin);
    this.tokens = this.burstMin;
  }

  /** Add the tokens earned over `dt` seconds at `share` of the cap. */
  refill(dt: number, share: number): void {
    if (!(dt > 0)) return;
    const rate = (this.perMinute * share) / 60;
    const burst = Math.max(this.burstMin, rate * this.burstSeconds);
    this.tokens = Math.min(burst, this.tokens + rate * dt);
  }

  /** Whole commands that may be issued now. */
  get left(): number {
    return Math.floor(this.tokens + 1e-9);
  }

  /** Spend one command when at least `1 + reserve` are left (low priority callers keep a reserve). */
  take(reserve = 0): boolean {
    if (this.tokens + 1e-9 < 1 + reserve) return false;
    this.tokens -= 1;
    this.issued++;
    return true;
  }
}
