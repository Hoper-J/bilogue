declare module 'claude-code' {
  interface PluginState {
    bilogue: {
      /** By the id of what was sent, or of the call they answered: what the user typed, encoded (`hooks/kept.ts`). */
      typed: StateFamily<string>
      /** By the id of a text the model wrote: the translation of each of its pieces, encoded. */
      reply: StateFamily<string>
      /** The names of those that are kept with the conversation, the oldest first. */
      order: string[]
      /** By the id of a row placed under a long reply: the translation it shows. */
      placed: StateFamily<string>
    }
  }
}
