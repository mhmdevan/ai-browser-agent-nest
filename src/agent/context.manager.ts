import { AgentEvent, AgentState } from './agent.types';

export class ContextManager {
  constructor(private readonly maxEvents: number = 40) {}

  addEvent(state: AgentState, event: AgentEvent): AgentState {
    const events = [...state.events, event];
    if (events.length <= this.maxEvents) {
      return { ...state, events };
    }
    const trimmed = events.slice(-this.maxEvents);
    return { ...state, events: trimmed };
  }
}
