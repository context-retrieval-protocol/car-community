import { BaseRepository } from "./base.repository.js";

export class NamespaceRepository extends BaseRepository {
  async exists(name: string): Promise<boolean> {
    return (await this.client.namespace.count({ where: { name } })) > 0;
  }

  /** Adds a namespace awaiting proof of control. */
  async addPending(name: string, challenge: { name: string; value: string }): Promise<void> {
    await this.client.namespace.create({ data: { name, state: "pending", challengeName: challenge.name, challengeValue: challenge.value } });
  }
}
