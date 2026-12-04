/** Stable identity and response ordering for one mounted Source tab. */
export interface SourceRequestIdentity {
  readonly sessionId: string;
  readonly contentId: string;
  readonly revision: number;
  readonly reloadToken: number;
}

/** Include Session identity as well as resource identity; paths can repeat across Sessions. */
export function sourceRequestKey(identity: SourceRequestIdentity): string {
  return JSON.stringify([
    identity.sessionId,
    identity.contentId,
    identity.revision,
    identity.reloadToken,
  ]);
}

/** A response may update Source only while its request is the newest live request. */
export class SourceRequestSequence {
  private generation = 0;

  begin(): number {
    this.generation += 1;
    return this.generation;
  }

  isCurrent(generation: number): boolean {
    return this.generation === generation;
  }

  invalidate(generation: number): void {
    if (this.isCurrent(generation)) this.generation += 1;
  }
}

/** Old state is never rendered under a different request identity. */
export function sourceStateMatchesRequest(stateKey: string, requestKey: string): boolean {
  return stateKey === requestKey;
}
