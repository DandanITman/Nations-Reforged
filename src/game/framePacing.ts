/** Render deadlines in RAF milliseconds. Carry small overruns so e.g. 144 Hz can
 * deliver 60 fps. After a stall, draw once and drop the missed deadlines. */
export class FramePacing {
  private next = 0;
  private limit = -1;

  due(now: number, limit: number): boolean {
    if (this.limit !== limit) {
      this.limit = limit;
      this.next = now;
    }
    if (!limit) return true;
    if (now + .5 < this.next) return false;
    const period = 1000 / limit;
    this.next = (now - this.next >= period ? now : this.next) + period;
    return true;
  }
}
