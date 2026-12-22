// Team invitations store Moderator as "agent". Only use this gate within Copilot.
export const canUseCopilot = (role: unknown) =>
  role === 'owner' || role === 'admin' || role === 'agent';
