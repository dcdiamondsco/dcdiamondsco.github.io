import { json, readJsonBody } from "./http.mjs";
import {
  getDb, getSession, getCustomer, upsertCustomer, listProjects, createProject, loadProject, saveProject,
  publicProject, paymentPricing, cleanAttribution, followUpQuestions, clean, sheetEvent, customerKey, followKey, recordVisit, isWhatsAppOnly, accountLink, sendEmail, emailShell, escapeHtml, siteUrl, getStripe, draftKey, plainShell, newToken, sha, LOGIN_TTL_MS, normaliseEmail, validEmail, moveProjects, readCookie, COOKIE_NAME, clientTitle, STAGES
} from "./account-lib.mjs";
import { sendTelegram, telegramReady, skipPingFor } from "./telegram.mjs";

const emailMode = (body) => body.contactMode === "email";
const contactOf = (email, customer) => isWhatsAppOnly(email) ? ((customer && customer.phone) ? `WhatsApp ${customer.phone}` : "new customer") : email;

const notifyOwner = async (request, subject, lines) => {
  try {
    const to = String(process.env.ADMIN_NOTIFY_EMAIL || "hello@ladfox.com").trim();
    const rows = lines.flatMap((l) => String(l).split("\n")).map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^([A-Za-z][A-Za-z ]{0,24}):\s*(.+)$/);
      return m
        ? `<tr><td style="padding:7px 14px 7px 0;color:#8b9099;font-size:14px;white-space:nowrap;vertical-align:top">${escapeHtml(m[1])}</td><td style="padding:7px 0;color:#ffffff;font-size:16px;font-weight:600">${escapeHtml(m[2])}</td></tr>`
        : `<tr><td colspan="2" style="padding:9px 0;color:#d6d9df;font-size:15px">${escapeHtml(l)}</td></tr>`;
    }).join("");
    const body = `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;text-align:left;max-width:100%">${rows}</table>`;
    await sendEmail({
      to, subject, text: lines.join("\n"),
      html: emailShell(subject, body, "Open admin", `${siteUrl(request)}/ladfox-admin`, { noSign: true })
    });
  } catch (error) {
    console.error("owner notification failed", error.message);
  }
};

export default async (request) => {
  const db = await getDb();
  const session = await getSession(db, request);
  if (!session) return json({ error: "signed_out" }, 401);
  let email = session.email;

  if (request.method === "GET") {
    await recordVisit(db, email, "seen");
    const stored = await getCustomer(db, email);
    const customer = stored || { email };
    const projects = (await listProjects(db, email)).map((p) => publicProject(p, customer));
    const pend = await db.get(followKey(email), { type: "json" }).catch(() => null);
    if (pend && Date.now() - (pend.seen || 0) > 60_000) await db.setJSON(followKey(email), { ...pend, seen: Date.now() }).catch(() => {});
    const draft = await db.get(draftKey(email), { type: "json" });
    const openDraft = draft && !draft.projectId && draft.exp > Date.now()
      ? { resumeUrl: `/design/your-ring?resume=${encodeURIComponent(draft.token)}`, updatedAt: draft.updatedAt }
      : null;
    // Phone ping when a customer opens their dashboard (?open=1 is sent on page load only, not by the live refresh).
    // Skipped on our own devices (the admin page marks them), for listed test emails, and within 30 minutes of the last ping.
    const url = new URL(request.url);
    const owner = request.headers.get("x-lfx-owner") === "1";
    if (url.searchParams.get("open") === "1" && !owner && stored && telegramReady() && !skipPingFor(email)) {
      const lastPing = customer.lastPingAt ? Date.parse(customer.lastPingAt) : 0;
      if (Date.now() - lastPing > 30 * 60_000) {
        await db.setJSON(customerKey(email), { ...customer, lastPingAt: new Date().toISOString() }).catch(() => {});
        const latest = projects.slice().sort((a, b) => Date.parse(b.updatedAt || b.createdAt || 0) - Date.parse(a.updatedAt || a.createdAt || 0))[0];
        const who = customer.name || contactOf(email, customer);
        const time = new Date().toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
        const ring = latest ? `${latest.title}${STAGES[latest.stage] ? ` (${STAGES[latest.stage]})` : ""}` : "No ring request yet";
        await sendTelegram([`👀 ${who} just opened their dashboard`, `Ring: ${ring}`, `Time: ${time}`, `${siteUrl(request)}/ladfox-admin`].join("\n"));
      }
    }
    return json({ customer: { email, name: customer.name || "", phone: customer.phone || "", ringFor: customer.ringFor || "", ringName: customer.ringName || "" }, projects, draft: openDraft });
  }

  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { Allow: "GET, POST" });

  let body;
  try { body = await readJsonBody(request, 12_000); } catch (e) { return json({ error: e.message }, 400); }

  if (body.action === "start-path") {
    const kind = body.kind === "design" || body.kind === "price" ? body.kind : "";
    if (!kind) return json({ error: "Invalid choice." }, 400);
    const existing = (await getCustomer(db, email)) || { email, createdAt: new Date().toISOString() };
    await db.setJSON(customerKey(email), { ...existing, email, startKind: kind, startAt: new Date().toISOString() });
    return json({ ok: true });
  }

  if (body.action === "ring-for") {
    const ringFor = body.ringFor === "Myself" || body.ringFor === "A loved one" ? body.ringFor : "";
    if (!ringFor) return json({ error: "Invalid choice." }, 400);
    const existing = (await getCustomer(db, email)) || { email, createdAt: new Date().toISOString() };
    await db.setJSON(customerKey(email), { ...existing, email, ringFor, ringName: ringFor === "Myself" ? "" : clean(body.ringName, 40) });
    return json({ ok: true });
  }

  if (body.action === "profile") {
    const name = clean(body.name, 80);
    const phone = clean(body.phone, 30);
    await upsertCustomer(db, email, { name, phone });
    return json({ ok: true });
  }

  if (body.action === "request") {
    /* Everyone starts on a private placeholder address. If they chose "Prefer email" and typed an
       address nobody has an account under yet, the account moves onto that real address now, so
       it shows properly in admin and our emails reach them. An address that already has an account
       is never taken over from here (that would open someone else's dashboard); it stays on the enquiry. */
    const typed = normaliseEmail(body.contactEmail);
    if (isWhatsAppOnly(email) && body.contactMode === "email" && validEmail(typed) && !isWhatsAppOnly(typed) && !(await getCustomer(db, typed))) {
      const old = (await getCustomer(db, email)) || {};
      await db.setJSON(customerKey(typed), { ...old, email: typed, emailFromForm: true });
      await moveProjects(db, email, typed, old.name || "");
      const draft = await db.get(draftKey(email), { type: "json" }).catch(() => null);
      if (draft) { await db.setJSON(draftKey(typed), { ...draft, email: typed }); await db.delete(draftKey(email)).catch(() => {}); }
      const sid = readCookie(request, COOKIE_NAME);
      if (sid) await db.setJSON(`sessions/${sha(sid)}`, { ...session, email: typed });
      await db.delete(customerKey(email)).catch(() => {});
      await db.delete(followKey(email)).catch(() => {});
      email = typed;
    }
    const customer = (await getCustomer(db, email)) || { email };
    const title = clean(body.title, 140);
    const details = clean(body.details, 3000);
    if (!title || details.length < 10) return json({ error: "Please give your design a name and describe what you have in mind." }, 400);

    const existing = await listProjects(db, email);
    // An identical request in the last 10 minutes is a repeat (the customer pressed send again after a slow reply):
    // hand back the one we already have instead of creating and emailing a second copy.
    const repeat = existing.find((p) => p.type === "design-request" && p.title === title && p.details === details && Date.now() - Date.parse(p.createdAt) < 10 * 60_000);
    if (repeat) return json({ ok: true, project: publicProject(repeat, customer) });
    if (existing.filter((p) => p.type === "design-request" && Date.now() - Date.parse(p.createdAt) < 24 * 3600_000).length >= 5) {
      return json({ error: "You have sent several requests today. We will reply to those first." }, 429);
    }

    await db.delete(followKey(email)).catch(() => {});
    const phone = String(body.phone || "").replace(/[^\d+\s()-]/g, "").trim().slice(0, 20);
    // We must be able to reach the customer: a number or a valid email is required (email is required once "Prefer email" is chosen).
    const typedEmailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(body.contactEmail || "").trim());
    if (body.contactMode === "email" && !typedEmailOk) {
      return json({ error: "Please add a valid email address so we can reply to you." }, 400);
    }
    if (isWhatsAppOnly(email) && !customer.phone && !typedEmailOk && phone.replace(/\D/g, "").length < 7) {
      return json({ error: "Please add your WhatsApp number or an email address so we can reply to you." }, 400);
    }
    if (!emailMode(body) && phone.replace(/\D/g, "").length >= 7 && !customer.phone) {
      await upsertCustomer(db, email, { phone, whatsapp: true, whatsappConsentAt: new Date().toISOString() });
      customer.phone = phone;
    }
    const project = await createProject(db, {
      email, name: customer.name, type: "design-request", title, details,
      ringType: body.ringType, budget: body.budget, attribution: body.attribution
    });
    // The sheet log and both emails run side by side (not one after another) so a slow mail server can't push the reply past Netlify's time limit.
    const sheetJob = sheetEvent({ type: "request", email, name: customer.name || "", title: project.title, ringType: project.ringType || "", budget: project.budget || "", details: project.details, ringFor: customer.ringFor || "", ringName: customer.ringName || "", attribution: project.attribution ? JSON.stringify(project.attribution) : "" });
    const detailLines = String(project.details || "").split("\n").filter((l) => l.trim() && !/^\[.*\]$/.test(l.trim()));
    const contactEmail = isWhatsAppOnly(email) && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(body.contactEmail || "").trim()) ? String(body.contactEmail).trim().slice(0, 120) : "";
    const waLink = isWhatsAppOnly(email) ? await accountLink(request, email) : "";
    const ownerJob = notifyOwner(request, `New design request: ${customer.name || contactOf(email, customer)}`, [
      ...(customer.name ? [`Name: ${customer.name}`] : []), ...(isWhatsAppOnly(email) ? (contactEmail ? [`Email (typed on the form, not verified): ${contactEmail}`, ...(customer.phone ? [`WhatsApp: ${customer.phone}`] : []), `Dashboard link: ${waLink}`] : customer.phone ? [`WhatsApp: ${customer.phone}`, "Contact by: WhatsApp only (no email given)", `Dashboard link: ${waLink} (send this on WhatsApp so they can get back in)`] : ["No email or phone given (they only filled in the form)", `Dashboard link: ${waLink}`]) : [`Email: ${email}`]),
      ...(project.budget ? [`Budget: ${project.budget}`] : []),
      ...detailLines,
      ...(Number(body.photos) > 0 ? [`Photos: ${Math.min(Number(body.photos), 3)} attached (see admin)`] : [])
    ]);
    const welcomeJob = (async () => {
    try {
      const first0 = String(customer.name || "").trim().split(/\s+/)[0];
      const first = first0 ? first0.charAt(0).toUpperCase() + first0.slice(1) : "";
      const hi = first ? `Hi ${first},` : "Hi there,";
      const token = newToken();
      await db.setJSON(`logins/${sha(token)}`, { email, exp: Date.now() + 10 * LOGIN_TTL_MS, reusable: true });
      const link = `${siteUrl(request)}/account?token=${encodeURIComponent(token)}`;
      const WA = "https://wa.me/447853362904", CALL = "tel:+441182111872";
      const pill = (href, label, solid) => `<a href="${href}" style="display:inline-block;margin:5px 4px;padding:13px 26px;border-radius:999px;font-size:15px;font-weight:700;text-decoration:none;${solid ? "background:#dfe3ea;color:#0a0a0a" : "background:#26272b;color:#ffffff"}">${label}</a>`;
      const gaps = followUpQuestions(project.details);
      // Only ask about timing when they filled everything in: one clear question gets more replies than three.
      const ringPhrase = /['\u2019\d]/.test(project.title) ? project.title : project.title.toLowerCase();
      const questions = [...gaps, ...(gaps.length || /^Timeframe:/mi.test(project.details || "") ? [] : ["Is there a date you are hoping to have it by, or are you just starting to look? It helps us plan around you."])];
      const qHtml = questions.length ? `${questions.map((q) => `<p style="margin:16px 0 0">${escapeHtml(q)}</p>`).join("")}<p style="margin:12px 0 0">Just reply to this email, or message us from your dashboard.</p>` : "";
      // Nudge them to add inspiration pictures or extra detail when they have not, so our first design is closer to what they have in mind.
      const noPhotos = !(Number(body.photos) > 0);
      const uploadLine = noPhotos
        ? "If you have any inspiration pictures, screenshots or links, or anything else you would like us to know, you are very welcome to upload them to your dashboard. The more we can see of the look you love, the closer our first design will be."
        : (gaps.length ? "If there is anything else you would like to add, such as more details or further pictures, you can do that from your dashboard at any time." : "");
      const uploadHtml = uploadLine ? `<p style="margin:16px 0 0">${escapeHtml(uploadLine)}</p>` : "";
      const uploadText = uploadLine ? `\n\n${uploadLine}` : "";
      const signHtml = `<p style="margin:16px 0 0">I look forward to hearing from you.</p><p style="margin:22px 0 0">Kind regards,<br>Lydia</p>`;
      const qText = questions.length ? `\n\n${questions.join("\n\n")}\n\nJust reply to this email, or message us from your dashboard.` : "";
      const bodyHtml = `<p style="margin:0">${escapeHtml(hi)} thank you for sending your request. We can’t wait to begin designing your ring.</p><p style="margin:16px 0 0">We will create your complimentary design and be in touch shortly. Your personal dashboard is open whenever you want to check progress, upload inspiration images, add details or message us.</p>${qHtml}${uploadHtml}${signHtml}`;
      const buttons = `${pill(link, "Go to my dashboard", true)}<p style="margin:30px 0 8px;font-size:14px;color:#8b9099">Prefer to talk it through?</p>${pill(WA, "WhatsApp us")}${pill(CALL, "Call us")}`;
      await sendEmail({
        to: email,
        subject: "Welcome to LADFOX",
        text: `${hi} thank you for sending your request. We can’t wait to begin designing your ring.\n\nWe will create your complimentary design and be in touch shortly. You can upload inspiration images, add details or message us from your dashboard.${qText}${uploadText}\n\nI look forward to hearing from you.\n\nKind regards,\nLydia\n\nGo to your dashboard:\n${link}\n\nPrefer to talk it through? WhatsApp us: ${WA}\nOr call us: ${CALL}`,
        html: plainShell("", bodyHtml, buttons, { noSign: true })
      });
    } catch (error) {
      console.error("request confirmation email failed", error.message);
    }
    })();
    let timer;
    await Promise.race([Promise.allSettled([sheetJob, ownerJob, welcomeJob]), new Promise((resolve) => { timer = setTimeout(resolve, 8000); })]);
    clearTimeout(timer);
    return json({ ok: true, project: publicProject(project, await getCustomer(db, email)) });
  }

  if (body.action === "message") {
    const project = await loadProject(db, email, clean(body.id, 40));
    const text = clean(body.text, 2000);
    if (!project) return json({ error: "Order not found." }, 404);
    if (!text) return json({ error: "Please write a message." }, 400);
    if (project.updates.length > 200) return json({ error: "This thread is full. Please email hello@ladfox.com." }, 400);
    const now = new Date().toISOString();
    project.updates.push({ at: now, by: "customer", text });
    project.updatedAt = now;
    project.customerUnread = true;
    project.replied = true; project.repliedBy = "dashboard"; project.repliedAt = now;
    project.responded = false; project.respondedBy = ""; // they wrote to us, so it needs an answer again
    await saveProject(db, project);
    await notifyOwner(request, `Message about "${project.title}"`, [`${project.name || contactOf(email)} (${contactOf(email)})`, text]);
    return json({ ok: true, project: publicProject(project, await getCustomer(db, email)) });
  }

  if (body.action === "approve") {
    const project = await loadProject(db, email, clean(body.id, 40));
    if (!project) return json({ error: "Order not found." }, 404);
    if (!(project.files || []).some((f) => f.by !== "customer")) return json({ error: "There is no design to approve yet." }, 400);
    if (project.stage !== 3) return json({ error: "This design is not waiting for approval." }, 400);
    const now = new Date().toISOString();
    project.stage = 4;
    project.updatedAt = now;
    project.updates.push({ at: now, by: "customer", text: "I approve the design.", stage: 4 });
    await saveProject(db, project);
    await notifyOwner(request, `CAD approved: "${project.title}"`, [`${project.name || contactOf(email)} (${contactOf(email)})`, "The customer approved the CAD."]);
    return json({ ok: true, project: publicProject(project, await getCustomer(db, email)) });
  }

  if (body.action === "pay") {
    const project = await loadProject(db, email, clean(body.id, 40));
    const payment = project?.payments?.find((p) => p.id === clean(body.paymentId, 40));
    if (!project || !payment) return json({ error: "Payment not found." }, 404);
    if (payment.status === "paid") return json({ error: "This has already been paid." }, 400);
    const stripe = await getStripe();
    if (!stripe) return json({ error: "Payments are temporarily unavailable. Please contact hello@ladfox.com." }, 503);
    const origin = siteUrl(request);
    const price = paymentPricing(payment);
    try {
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        ...(!email.toLowerCase().endsWith("@whatsapp.ladfox.invalid") ? { customer_email: email } : {}),
        client_reference_id: `acct-${project.id}-${payment.id}`,
        line_items: [{
          quantity: 1,
          price_data: {
            currency: "gbp",
            unit_amount: price.payPence,
            product_data: { name: payment.itemName || "Bespoke Engagement Ring", description: payment.itemDescription || payment.label }
          }
        }],
        metadata: { account_payment: "1", project_id: project.id, payment_id: payment.id, customer_email: email, product: project.title, pay_pence: String(price.payPence) },
        payment_intent_data: { metadata: { account_payment: "1", project_id: project.id, payment_id: payment.id } },
        success_url: `${origin}/account?paid=1`,
        cancel_url: `${origin}/account`
      });
      return json({ ok: true, url: session.url });
    } catch (error) {
      console.error("account checkout failed", error.message);
      return json({ error: "We could not start the payment. Please try again or contact hello@ladfox.com." }, 502);
    }
  }

  return json({ error: "Unknown action." }, 400);
};
