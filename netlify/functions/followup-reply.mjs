export const PROCEED_LABELS = Object.freeze({
  "proceed-lab": "Explore lab-grown diamonds",
  "proceed-budget": "Talk through my budget",
  "proceed-design": "Discuss my ring design",
  "proceed-compare-origins": "Compare natural and lab-grown diamonds",
  "proceed-two": "Compare the two diamonds",
  "proceed-resume": "Pick up where we left off",
  "proceed-natural": "Compare the natural diamonds",
  "proceed-oval": "See the oval diamond options",
  "proceed-diamonds": "Compare the diamond options",
  "proceed-marquise": "Discuss the marquise diamond",
  "proceed-emily": "Continue with Emily’s ring",
  "proceed-trilogy": "Talk through the trilogy options",
  "proceed-sketch": "Refine my sketch",
  "proceed-cushion": "Compare the two cushion diamonds"
});
export const isProceeding = (s) => typeof s === "string" && Object.hasOwn(PROCEED_LABELS, s);
export const validFollowupChoice = (s) => s === "thinking" || isProceeding(s);
export const validFollowupProject = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{8,40}$/.test(id);
export const canSendFollowup = (p) => p?.type === "design-request" && Number.isInteger(p.stage) && p.stage >= 0 && p.stage < 2
  && !(p.payments || []).some((payment) => payment.status === "paid");
export const followupReplyPrefix = (p) => `followup-replies/${p.id}`;
const key = (p, choice) => `${followupReplyPrefix(p)}/${choice}`;
export const getFollowupReply = async (db, project) => {
  const [declined, proceeding, thinking] = await Promise.all(["declined", "proceeding", "thinking"].map((choice) =>
    db.get(key(project, choice), { type: "json" })));
  return declined || proceeding || thinking || null;
};
export const saveFollowupReply = async (db, project, choice) => {
  if (!validFollowupChoice(choice) || !validFollowupProject(project.id)) throw new Error("Invalid follow-up reply.");
  const current = await getFollowupReply(db, project);
  if (current?.choice === "declined" || isProceeding(current?.choice) || current?.choice === choice) return current;
  // A request to proceed takes priority over a concurrent or outdated hold.
  const slot = isProceeding(choice) ? "proceeding" : choice;
  await db.setJSON(key(project, slot), { choice, at: new Date().toISOString(), ...(isProceeding(choice) ? { label: PROCEED_LABELS[choice] } : {}) });
  return getFollowupReply(db, project);
};
