import type { LoftyClient } from '../client';
import { requirePathParam } from '../errors';
import { generateIdempotencyKey } from '../idempotency';
import type {
  CastVoteParams,
  CastVoteResponse,
  CreateMotionParams,
  CreateMotionResponse,
  GetElectionResponse,
  GovernanceElectionRef,
  MotionRef,
  GovernanceResultsResponse,
  GovernanceDiscussionResponse,
  VotingPowerResponse,
  ReviseMotionParams,
  ReviseMotionResponse,
  SecondMotionResponse,
  WithdrawMotionResponse,
  ListElectionsParams,
  ListElectionsResponse,
} from '../types';

const path = '/public/v1/account/governance';

function motionText({ name, description, question, type, choices }: CreateMotionParams) {
  return {
    name, description, question, type,
    choices: type !== 'Ranking' && choices === undefined ? ['Yes', 'No'] : choices,
  };
}

export class GovernanceResource {
  constructor(private readonly client: LoftyClient) {}

  /** Active elections and recent outcomes for properties you currently own. */
  async list({ propertyId, status }: ListElectionsParams = {}): Promise<ListElectionsResponse> {
    return this.client._request('GET', path, { params: { propertyId, status } });
  }

  /** Read the full motion and exact ballot choices. */
  async get({ propertyId, electionId }: GovernanceElectionRef): Promise<GetElectionResponse> {
    requirePathParam(propertyId, 'propertyId');
    requirePathParam(electionId, 'electionId');
    return this.client._request('GET', path, { params: { propertyId, electionId } });
  }

  /** File an ordinary motion for Lofty review. Reuse the key for retries only. */
  async createMotion(params: CreateMotionParams, idempotencyKey?: string): Promise<CreateMotionResponse> {
    const { propertyId } = params;
    requirePathParam(propertyId, 'propertyId');
    return this.client._request('POST', path, {
      body: { action: 'create_motion', propertyId, ...motionText(params) },
      idempotencyKey: idempotencyKey ?? generateIdempotencyKey(),
    });
  }

  /** Read Community comments and replies for a motion. */
  async discussion({ propertyId, electionId, cursor }: GovernanceElectionRef & { cursor?: string }): Promise<GovernanceDiscussionResponse> {
    requirePathParam(propertyId, 'propertyId');
    requirePathParam(electionId, 'electionId');
    return this.client._request('GET', path, { params: { view: 'discussion', propertyId, electionId, cursor } });
  }

  /** Historical outcomes, including ranked rounds when available. */
  async results({ propertyId, cursor }: { propertyId: string; cursor?: string }): Promise<GovernanceResultsResponse> {
    requirePathParam(propertyId, 'propertyId');
    return this.client._request('GET', path, { params: { view: 'results', propertyId, cursor } });
  }

  /** Current voting weight, even if no election is open. */
  async votingPower({ propertyId }: { propertyId: string }): Promise<VotingPowerResponse> {
    requirePathParam(propertyId, 'propertyId');
    return this.client._request('GET', path, { params: { view: 'voting_power', propertyId } });
  }

  /** Start discussion on another owner's motion. This does not cast a vote. */
  second(motion: MotionRef, idempotencyKey?: string): Promise<SecondMotionResponse> {
    return this.motionAction('second', motion, idempotencyKey);
  }

  /** Replace wording before voting. A published edit requires review and a new second. */
  editMotion(params: ReviseMotionParams, idempotencyKey?: string): Promise<ReviseMotionResponse> {
    return this.motionAction('edit', params, idempotencyKey, params);
  }

  /** Respond to a reviewer's correction request. */
  resubmitMotion(params: ReviseMotionParams, idempotencyKey?: string): Promise<ReviseMotionResponse> {
    return this.motionAction('resubmit', params, idempotencyKey, params);
  }

  /** Permanently withdraw your motion before voting. */
  withdrawMotion(motion: MotionRef, idempotencyKey?: string): Promise<WithdrawMotionResponse> {
    return this.motionAction('withdraw', motion, idempotencyKey);
  }

  private async motionAction<T>(
    action: 'second' | 'edit' | 'resubmit' | 'withdraw',
    { propertyId, electionId, motionVersion }: MotionRef,
    idempotencyKey?: string,
    text?: CreateMotionParams,
  ): Promise<T> {
    requirePathParam(propertyId, 'propertyId');
    requirePathParam(electionId, 'electionId');
    requirePathParam(motionVersion, 'motionVersion');
    return this.client._request('POST', path, {
      body: { action, propertyId, electionId, motionVersion, ...(text && motionText(text)) },
      idempotencyKey: idempotencyKey ?? generateIdempotencyKey(),
    });
  }

  /** Submit one ballot. Only the web app can change an existing vote. */
  async vote({ propertyId, electionId, vote }: CastVoteParams, idempotencyKey?: string): Promise<CastVoteResponse> {
    requirePathParam(propertyId, 'propertyId');
    requirePathParam(electionId, 'electionId');
    return this.client._request('POST', path, {
      body: { action: 'vote', propertyId, electionId, vote },
      idempotencyKey: idempotencyKey ?? generateIdempotencyKey(),
    });
  }
}
