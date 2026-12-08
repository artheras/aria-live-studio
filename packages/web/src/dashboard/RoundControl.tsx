import { useEffect, useRef, useState } from "react";
import type { Eligibility, Execution, LiveState, Round, Settings } from "@aria-live/shared";
import type { AriaApi, Me } from "../lib/api";
import { ApiRequestError } from "../lib/api";
import { PHASE_LABEL, STEPS, ballotNumber, isExecutionActive, stepIndex, totalVotes, winnerIdea } from "../lib/round";
import { clock, duration, useNow } from "../lib/time";
import { executorInfo } from "../lib/agents";
import { Btn, Spinner, useActions } from "./actions";
import { TaskCard, TaskEditor } from "./TaskCard";
import { copyText } from "./Drawer";
import { isSfxEnabled, playCue, setSfxEnabled } from "../lib/sound";

const KEY = "round";

export function PhaseStepper({ round }: { round: Round | null }) {
  const current = stepIndex(round);
  const failed =
    round?.phase === "rejected" || (round?.phase === "done" && round.execution?.status !== "succeeded");
  return (
    <ol className="stepper" aria-label="Round progress">
      {STEPS.map((s, i) => {
        const state = i < current ? "done" : i === current ? "current" : "todo";
        return (
          <li
            key={s.key}
            className={`stepper__step is-${state} ${state === "current" && failed ? "is-failed" : ""}`}
            aria-current={state === "current" ? "step" : undefined}
          >
            <span className="stepper__dot">{state === "done" ? "✓" : i + 1}</span>
            <span className="stepper__label">{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

const THEME_PRESETS = ["Boss fight mechanic", "UI & animations", "Physics Sandbox", "Robot Control", "Mini-game"];
const ROUND_MODIFIERS = ["Speedrun MVP", "Low-G Moon", "Storm Wind", "Extra Juice", "Retro Pixel"];

function PromptForm({
  label,
  onSubmit,
  pending,
}: {
  label: string;
  onSubmit: (prompt: string, modifiers: string[]) => void;
  pending: boolean;
}) {
  const [prompt, setPrompt] = useState("");
  const [modifiers, setModifiers] = useState<string[]>([]);

  const toggleMod = (mod: string) => {
    setModifiers((prev) =>
      prev.includes(mod) ? prev.filter((m) => m !== mod) : prev.length < 3 ? [...prev, mod] : prev,
    );
  };

  return (
    <div className="prompt-wrap">
      <form
        className="prompt-form prompt-form--stacked"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(prompt.trim(), modifiers);
        }}
      >
        <label className="field field--grow">
          <span className="field__eyebrow">Round theme (optional)</span>
          <span className="field-input-wrap">
            <svg className="field-input-wrap__icon" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2l2.1 6.9L21 11l-6.9 2.1L12 20l-2.1-6.9L3 11l6.9-2.1L12 2z" />
            </svg>
            <input
              id="round-theme-input"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g., Floating Islands, Boss fight mechanic..."
              maxLength={140}
            />
          </span>
          <span className="field__hint">This sets the vibe for your community build.</span>
        </label>
        <Btn type="submit" variant="primary" size="lg" pending={pending} className="btn--full">
          {label}
        </Btn>
      </form>
      <p className="muted prompt-caption">
        <svg className="prompt-caption__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M12 2l7 3v6c0 5-3.5 9-7 11-3.5-2-7-6-7-11V5l7-3z" />
          <path d="M9.5 12l2 2 3.5-3.5" />
        </svg>
        Your round will be live for your community to join and build.
      </p>
      <details className="prompt-options">
        <summary>Presets &amp; round rules{modifiers.length ? ` (${modifiers.length} active)` : ""}</summary>
        <div className="prompt-options__body">
          <div className="theme-chips" aria-label="Theme presets">
            {THEME_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="theme-chip"
                onClick={() => setPrompt(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
          <div className="modifier-strip" aria-label="Round rules">
            <span className="modifier-strip__label">Rules</span>
            {ROUND_MODIFIERS.map((mod) => {
              const active = modifiers.includes(mod);
              return (
                <button
                  key={mod}
                  type="button"
                  className={`modifier-switch ${active ? "is-active" : ""}`}
                  aria-pressed={active}
                  onClick={() => toggleMod(mod)}
                >
                  <span className="modifier-switch__dot" aria-hidden="true" />
                  {mod}
                </button>
              );
            })}
          </div>
        </div>
      </details>
    </div>
  );
}

function Countdown({ endsAt, totalSec, offset }: { endsAt: number | null; totalSec: number; offset: number }) {
  const now = useNow(250) + offset;
  if (!endsAt) {
    return (
      <div className="countdown countdown--manual">
        <span className="countdown__time">Open</span>
        <span className="muted">No timer — close the vote when chat is ready.</span>
      </div>
    );
  }
  const left = Math.max(0, endsAt - now);
  const pct = totalSec > 0 ? Math.min(100, (left / (totalSec * 1000)) * 100) : 0;
  return (
    <div className={`countdown ${left < 10_000 ? "is-urgent" : ""}`}>
      <span className="countdown__time num" aria-label="Time left">
        {duration(Math.ceil(left / 1000) * 1000)}
      </span>
      <div className="meter" aria-hidden="true">
        <div className="meter__fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="muted">{left === 0 ? "Closing…" : "until the vote closes"}</span>
    </div>
  );
}

function StepLog({ execution }: { execution: Execution }) {
  const ref = useRef<HTMLOListElement>(null);
  const count = execution.steps.length;
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);
  return (
    <ol className="steplog" ref={ref} aria-label="Execution log" aria-live="polite">
      {execution.steps.length === 0 && <li className="steplog__line muted">Waiting for the first step…</li>}
      {execution.steps.map((s, i) => (
        <li key={i} className={`steplog__line steplog__line--${s.kind} ${s.ok === false ? "is-bad" : ""}`}>
          <time className="steplog__at">{clock(s.at)}</time>
          <span className="steplog__dot" title={s.kind} aria-hidden="true" />
          <span className="steplog__text">{s.text}</span>
        </li>
      ))}
    </ol>
  );
}

const OUTCOME: Record<Execution["status"], { label: string; tone: string }> = {
  queued: { label: "Queued", tone: "info" },
  running: { label: "Running", tone: "info" },
  succeeded: { label: "Succeeded", tone: "good" },
  failed: { label: "Failed", tone: "bad" },
  cancelled: { label: "Cancelled", tone: "warn" },
};

function Outcome({ execution }: { execution: Execution }) {
  const { toast } = useActions();
  const branch = execution.branch;
  const o = OUTCOME[execution.status];
  const took = execution.endedAt ? duration(execution.endedAt - execution.startedAt) : null;
  return (
    <div className={`outcome outcome--${o.tone}`}>
      <div className="outcome__head">
        <span className={`pill pill--${o.tone}`}>{o.label}</span>
        {took && <span className="muted">in {took}</span>}
        <span className="muted">via {executorInfo(execution.executor).label}{executorInfo(execution.executor).viaMcp ? " (MCP)" : ""}</span>
      </div>
      {execution.summary && <p className="outcome__summary">{execution.summary}</p>}
      {execution.error && <p className="outcome__error">{execution.error}</p>}
      <dl className="outcome__facts">
        <div>
          <dt>Branch</dt>
          <dd>
            {branch ? (
              <span className="outcome__branch">
                <code>{branch}</code>
                <Btn
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const copied = await copyText(branch);
                    toast(copied ? "success" : "error", copied
                      ? "Branch copied"
                      : "Copy failed. Select the branch name to copy it manually.");
                  }}
                >
                  Copy
                </Btn>
              </span>
            ) : (
              <span className="muted">—</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Changed files</dt>
          <dd className="num">{execution.changedFiles.length}</dd>
        </div>
        {execution.clipUrl && (
          <div>
            <dt>Clip</dt>
            <dd>
              <a href={execution.clipUrl} target="_blank" rel="noreferrer">
                Watch the clip
              </a>
            </dd>
          </div>
        )}
      </dl>
      {execution.changedFiles.length > 0 && (
        <ul className="files">
          {execution.changedFiles.slice(0, 30).map((f) => (
            <li key={f}>
              <code>{f}</code>
            </li>
          ))}
          {execution.changedFiles.length > 30 && (
            <li className="muted">…and {execution.changedFiles.length - 30} more</li>
          )}
        </ul>
      )}
    </div>
  );
}

const VOTE_BADGE: Record<Exclude<Eligibility, "everyone">, string> = {
  subscribers: "Subscribers vote",
  vip_mod: "VIPs & mods vote",
};
const IDEA_BADGE: Record<Exclude<Eligibility, "everyone">, string> = {
  subscribers: "Subscriber ideas",
  vip_mod: "VIP & mod ideas",
};

/** Eligibility badges and the ineligible-attempt counter for the round header. */
function EligibilityBadges({ round, settings }: { round: Round | null; settings: Settings }) {
  if (!round || (round.phase !== "collecting" && round.phase !== "voting")) return null;
  const idea = round.phase === "collecting" && settings.ideaEligibility !== "everyone" ? IDEA_BADGE[settings.ideaEligibility] : null;
  const vote = settings.voteEligibility !== "everyone" ? VOTE_BADGE[settings.voteEligibility] : null;
  const ineligible = round.ineligible ?? 0;
  if (!idea && !vote && !ineligible) return null;
  return (
    <span className="round-badges">
      {idea && <span className="badge badge--elig">{idea}</span>}
      {vote && <span className="badge badge--elig">{vote}</span>}
      {ineligible > 0 && (
        <span className="muted num" title="!idea / !vote attempts refused by the eligibility settings this round">
          {ineligible} ineligible
        </span>
      )}
    </span>
  );
}

export interface RoundControlProps {
  round: Round | null;
  settings: Settings;
  me: Me;
  api: AriaApi;
  clockOffset: number;
  connectedAgents?: LiveState["connectedAgents"];
  onConnectAgent?: () => void;
}

export function RoundControl({
  round,
  settings,
  me,
  api,
  clockOffset,
  connectedAgents = [],
  onConnectAgent,
}: RoundControlProps) {
  const { run, isPending } = useActions();
  const pending = isPending(KEY);
  const [editing, setEditing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [targetAgent, setTargetAgent] = useState("");
  const [feedbackText, setFeedbackText] = useState("");
  const [diffText, setDiffText] = useState<string | null>(null);
  const [diffRisks, setDiffRisks] = useState<Array<{ file: string; category: string; reason: string }>>([]);
  const [sfx, setSfx] = useState(() => isSfxEnabled());
  const now = useNow(1000) + clockOffset;

  const phase = round?.phase ?? "idle";
  const task = round?.task ?? null;

  // Leave edit/reject modes when the phase or task changes underneath us.
  const taskId = task?.id;
  useEffect(() => {
    setEditing(false);
    setRejecting(false);
    setNote("");
    setDiffText(null);
  }, [phase, taskId]);

  const act = (fn: () => Promise<unknown>, success?: string) => run(KEY, fn, { success });

  const openRound = async (prompt: string, modifiers: string[] = []) => {
    await act(async () => {
      try {
        await api.openRound(prompt || undefined, modifiers.length ? modifiers : undefined);
        playCue("open");
      } catch (err) {
        // From done/rejected, the server may want an explicit reset first.
        if (err instanceof ApiRequestError && err.code === "wrong_phase" && phase !== "idle") {
          await api.resetRound();
          await api.openRound(prompt || undefined);
        } else throw err;
      }
    });
  };

  const winner = winnerIdea(round);
  const visibleIdeas = round?.ideas.filter((i) => !i.hidden).length ?? 0;
  const execution = round?.execution ?? null;
  const active = isExecutionActive(round);
  const approvedIdle = task?.status === "approved" && !active && phase !== "done" && phase !== "rejected";
  const executorBlocked = !me.executor.ok
    ? (me.executor.reason ?? `Executor "${me.executor.kind}" is not available`)
    : !settings.executorEnabled
      ? "Execution is disabled in Settings"
      : null;

  let title: string;
  let body: JSX.Element;

  if (!round || phase === "idle") {
    title = "Ready for a new round";
    body = (
      <>
        <p className="lede">Start a new interactive session and invite your community to join the build.</p>
        <PromptForm label="Open round" onSubmit={openRound} pending={pending} />
      </>
    );
  } else if (phase === "collecting") {
    title = `Round ${round.index} — collecting ideas`;
    body = (
      <>
        {round.prompt && <p className="round-prompt">“{round.prompt}”</p>}
        <p className="lede">
          <strong className="num">{visibleIdeas}</strong> {visibleIdeas === 1 ? "idea" : "ideas"} so far. Up to{" "}
          {settings.maxCandidates} go on the ballot.
        </p>
        <div className="actions">
          <Btn
            variant="primary"
            size="lg"
            pending={pending}
            disabled={visibleIdeas === 0}
            onClick={() => act(() => api.startVote())}
          >
            Start vote
          </Btn>
          <Btn variant="ghost" disabled={pending} onClick={() => act(() => api.resetRound())}>
            Reset round
          </Btn>
          {visibleIdeas === 0 && <span className="hint">Waiting for the first <code>!idea</code> in chat</span>}
        </div>
      </>
    );
  } else if (phase === "voting") {
    title = `Round ${round.index} — voting`;
    body = (
      <>
        {round.prompt && <p className="round-prompt">“{round.prompt}”</p>}
        <Countdown endsAt={round.votingEndsAt} totalSec={settings.voteDurationSec} offset={clockOffset} />
        <p className="lede">
          <strong className="num">{round.voters}</strong> {round.voters === 1 ? "voter" : "voters"} ·{" "}
          <strong className="num">{totalVotes(round)}</strong> votes. Chat votes with <code>!vote &lt;number&gt;</code>.
        </p>
        <div className="actions">
          <Btn variant="primary" size="lg" pending={pending} onClick={() => act(() => api.closeVote())}>
            Close vote
          </Btn>
        </div>
      </>
    );
  } else if (phase === "decided") {
    title = winner ? "We have a winner" : "Vote closed";
    body = winner ? (
      <>
        <div className="winner">
          <span className="winner__num">#{ballotNumber(round, winner.id)}</span>
          <div>
            <p className="winner__text">{winner.text}</p>
            <p className="muted">
              by @{winner.author.displayName || winner.author.login} ·{" "}
              {round.tallies.find((t) => t.ideaId === winner.id)?.votes ?? 0} votes
            </p>
          </div>
        </div>
        <p className="hint">
          {me.planner.kind === "model"
            ? `Aria will plan it with ${me.planner.model ?? "the configured model"}.`
            : "No model configured — Aria will use the built-in template plan."}
        </p>
        <div className="actions">
          <Btn variant="primary" size="lg" pending={pending} onClick={() => act(() => api.planTask())}>
            Plan with Aria
          </Btn>
          <Btn variant="ghost" disabled={pending} onClick={() => act(() => api.resetRound())}>
            Reset
          </Btn>
        </div>
      </>
    ) : (
      <>
        <p className="lede">No votes were cast, so there is nothing to plan. Reset and try another round.</p>
        <div className="actions">
          <Btn variant="primary" size="lg" pending={pending} onClick={() => act(() => api.resetRound())}>
            Reset
          </Btn>
        </div>
      </>
    );
  } else if (phase === "planning") {
    title = "Aria is planning";
    body = (
      <div className="planning">
        <Spinner />
        <div>
          <p className="lede">
            Turning {winner ? <strong>#{ballotNumber(round, winner.id)} “{winner.text}”</strong> : "the winning idea"} into a task…
          </p>
          <p className="muted">
            {me.planner.kind === "model" ? `Model: ${me.planner.model ?? "configured"}` : "Template planner"}
          </p>
        </div>
        <Btn variant="ghost" size="sm" disabled={pending} onClick={() => act(() => api.resetRound())}>
          Reset
        </Btn>
      </div>
    );
  } else if (active && execution) {
    const ex = executorInfo(execution.executor);
    title = ex.viaMcp ? `Running in ${ex.client} via MCP` : "Building in an isolated workspace";
    body = (
      <>
        <div className="exec-head">
          <span className={`badge ${ex.viaMcp ? "badge--agent" : "badge--ai"}`}>{ex.label}</span>
          <span className="pill pill--info">
            <span className="pulse" /> {OUTCOME[execution.status].label}
          </span>
          <span className="muted num">elapsed {duration(now - execution.startedAt)}</span>
          {execution.branch && (
            <span className="muted">
              on <code>{execution.branch}</code>
            </span>
          )}
          <Btn variant="danger" pending={pending} onClick={() => act(() => api.cancelExecution())} className="push-right">
            Cancel
          </Btn>
        </div>
        <StepLog execution={execution} />
        {execution.feedback && execution.feedback.length > 0 && (
          <div className="callout callout--info" role="status">
            <strong>Relayed feedback:</strong>
            <ul>
              {execution.feedback.map((f, i) => (
                <li key={`${f.at}-${i}`}>
                  <strong>{f.by}:</strong> {f.text}
                </li>
              ))}
            </ul>
          </div>
        )}
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            const msg = feedbackText.trim();
            if (!msg) return;
            void act(async () => {
              await api.sendTaskFeedback(msg);
              setFeedbackText("");
            }, "Feedback sent to coding agent");
          }}
        >
          <input
            value={feedbackText}
            onChange={(e) => setFeedbackText(e.target.value)}
            placeholder="Send live feedback to the coding agent…"
            maxLength={240}
            aria-label="Send live feedback to the coding agent"
          />
          <Btn type="submit" size="sm" variant="secondary" disabled={pending || !feedbackText.trim()}>
            Send
          </Btn>
        </form>
        {task && <TaskCard task={task} compact />}
      </>
    );
  } else if (phase === "awaiting_approval" && task && task.status === "draft") {
    title = "Review Aria's plan";
    body = editing ? (
      <TaskEditor
        task={task}
        pending={pending}
        onCancel={() => setEditing(false)}
        onSave={async (edit) => {
          if (await act(() => api.editTask(edit), "Task updated")) setEditing(false);
        }}
      />
    ) : (
      <>
        <TaskCard task={task} />
        {rejecting ? (
          <form
            className="reject-form"
            onSubmit={async (e) => {
              e.preventDefault();
              await act(() => api.rejectTask(note.trim() || undefined));
            }}
          >
            <label className="field field--grow">
              <span>Why reject? (optional, shown in history)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoFocus />
            </label>
            <Btn type="submit" variant="danger" pending={pending}>
              Confirm reject
            </Btn>
            <Btn variant="ghost" disabled={pending} onClick={() => setRejecting(false)}>
              Back
            </Btn>
          </form>
        ) : (
          <div className="actions">
            {connectedAgents && connectedAgents.length > 0 && (
              <select
                aria-label="Assign to agent"
                value={targetAgent}
                onChange={(e) => setTargetAgent(e.target.value)}
                disabled={pending}
              >
                <option value="">Any agent</option>
                {connectedAgents.map((a) => (
                  <option key={a.name} value={a.name}>
                    Assign: {a.name}
                  </option>
                ))}
              </select>
            )}
            <Btn
              variant="success"
              size="lg"
              pending={pending}
              onClick={() => {
                playCue("approve");
                void act(() => api.approveTask(targetAgent || null));
              }}
            >
              Approve
            </Btn>
            <Btn variant="secondary" disabled={pending} onClick={() => setEditing(true)}>
              Edit
            </Btn>
            <Btn variant="secondary" disabled={pending} onClick={() => act(() => api.planTask())}>
              Re-plan
            </Btn>
            <Btn variant="danger" disabled={pending} onClick={() => setRejecting(true)}>
              Reject
            </Btn>
          </div>
        )}
      </>
    );
  } else if (approvedIdle && task) {
    title = "Approved — ready to build";
    body = (
      <>
        <div className="build-options">
          <div className="build-option">
            <h3 className="build-option__title">Built-in executor</h3>
            <p className="muted">Aria Code works on a fresh branch in an isolated git worktree.</p>
            <Btn
              variant="primary"
              size="lg"
              pending={pending}
              disabled={!!executorBlocked}
              title={executorBlocked ?? undefined}
              onClick={() => act(() => api.startExecution())}
            >
              Run in isolated workspace
            </Btn>
            {executorBlocked && (
              <p className="callout callout--warn" role="note">
                <strong>Can't run yet:</strong> {executorBlocked}
              </p>
            )}
          </div>
          <div className="build-option build-option--agent">
            <h3 className="build-option__title">Your coding agent</h3>
            <p className="waiting">
              <span className="pulse" /> Waiting for a coding agent… (it can claim this task)
            </p>
            <p className="muted">Codex, Claude Code or Aria Code connected via MCP picks it up automatically.</p>
            {onConnectAgent && (
              <Btn variant="ghost" size="sm" onClick={onConnectAgent}>
                Connect a coding agent
              </Btn>
            )}
          </div>
        </div>
        <div className="actions">
          <Btn variant="ghost" size="sm" disabled={pending} onClick={() => act(() => api.resetRound())}>
            Reset round
          </Btn>
        </div>
        <TaskCard task={task} />
      </>
    );
  } else if (phase === "done") {
    title = execution?.status === "succeeded" ? "Shipped!" : "Round finished";
    body = (
      <>
        {execution ? <Outcome execution={execution} /> : <p className="lede">The round is complete.</p>}
        {execution && execution.steps.length > 0 && (
          <details className="details">
            <summary>Execution log ({execution.steps.length} steps)</summary>
            <StepLog execution={execution} />
          </details>
        )}
        {execution?.branch && (
          <div className="round-git-box">
            <div className="actions">
              <Btn
                variant="success"
                size="sm"
                pending={pending}
                onClick={() => act(() => api.mergeRound(), `Merged ${execution.branch}`)}
              >
                Merge to main
              </Btn>
              <Btn
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() => {
                  if (diffText !== null) {
                    setDiffText(null);
                    setDiffRisks([]);
                    return;
                  }
                  act(async () => {
                    const res = await api.roundDiff();
                    setDiffText(res.diff || res.stat || "No changes");
                    setDiffRisks(res.risks ?? []);
                  });
                }}
              >
                {diffText !== null ? "Hide diff" : "Inspect diff"}
              </Btn>
              <Btn
                variant="danger"
                size="sm"
                pending={pending}
                onClick={() => act(() => api.revertRound(), `Reverted branch ${execution.branch}`)}
              >
                Revert round ({execution.branch})
              </Btn>
            </div>
            {diffText !== null && diffRisks.length > 0 && (
              <div className="callout callout--warn" role="alert">
                <strong>Sensitive file changes detected:</strong>
                <ul>
                  {diffRisks.map((r) => (
                    <li key={`${r.category}:${r.file}`}>
                      <code>{r.file}</code> — {r.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {diffText !== null && <pre className="diff-preview">{diffText}</pre>}
          </div>
        )}
        {execution?.status === "failed" && task && (
          <div className="actions">
            <Btn
              variant="primary"
              size="sm"
              pending={pending}
              onClick={() => act(() => api.startExecution(), "Retrying build")}
            >
              Retry execution
            </Btn>
          </div>
        )}
        {task && <TaskCard task={task} compact />}
        <PromptForm label="Next round" onSubmit={openRound} pending={pending} />
      </>
    );
  } else if (phase === "rejected") {
    title = "Task rejected";
    body = (
      <>
        <p className="lede">
          {task?.note ? (
            <>
              Note: <em>{task.note}</em>
            </>
          ) : (
            "You passed on this plan."
          )}{" "}
          Re-plan the same winner, or move on.
        </p>
        <div className="actions">
          <Btn variant="secondary" pending={pending} onClick={() => act(() => api.planTask())}>
            Re-plan
          </Btn>
        </div>
        {task && <TaskCard task={task} compact />}
        <PromptForm label="Next round" onSubmit={openRound} pending={pending} />
      </>
    );
  } else {
    // awaiting_approval/executing without the data we expect: stay useful.
    title = PHASE_LABEL[phase];
    body = (
      <>
        {task ? <TaskCard task={task} /> : <p className="lede">Waiting for the server…</p>}
        <div className="actions">
          <Btn variant="ghost" disabled={pending} onClick={() => act(() => api.resetRound())}>
            Reset
          </Btn>
        </div>
      </>
    );
  }

  return (
    <section className="panel panel--round" aria-labelledby="round-h">
      {phase !== "idle" && <PhaseStepper round={round} />}
      <div className="panel__body">
        <div className="round-title">
          <h2 id="round-h">{title}</h2>
          <EligibilityBadges round={round} settings={settings} />
          {round?.modifiers?.map((m) => (
            <span key={m} className="badge badge--mod">
              {m}
            </span>
          ))}
          {phase !== "idle" && (
            <div className="round-title__meta">
              <button
                type="button"
                className={`sfx-toggle ${sfx ? "is-on" : ""}`}
                aria-pressed={sfx}
                onClick={() => {
                  const next = !sfx;
                  setSfxEnabled(next);
                  setSfx(next);
                  if (next) playCue("open");
                }}
              >
                SFX {sfx ? "ON" : "OFF"}
              </button>
              <span className={`phase-tag phase-tag--${phase}`}>
                {phase === "awaiting_approval" && task?.status === "approved" ? "Ready to build" : PHASE_LABEL[phase]}
              </span>
            </div>
          )}
        </div>
        {body}
      </div>
    </section>
  );
}
