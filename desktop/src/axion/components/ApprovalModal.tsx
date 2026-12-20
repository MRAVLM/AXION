import { useEffect, useState } from "react";
import { Check, MessageSquareText, ShieldAlert, X } from "lucide-react";
import type { UiRequest } from "../types";
import { Modal } from "./Modal";
import { Badge } from "./ui";

interface ApprovalModalProps {
  request: UiRequest | null;
  onResolve: (request: UiRequest, result: unknown) => void;
}

/// Host UI callbacks are the only way the KeylessAgent Core can act on a user decision.
/// Nothing is auto-approved. Closing, cancelling or rejecting answers with the safe "no".
export function ApprovalModal({ request, onResolve }: ApprovalModalProps) {
  const [answer, setAnswer] = useState("");
  const [choiceNote, setChoiceNote] = useState<string | null>(null);

  useEffect(() => {
    setAnswer("");
    setChoiceNote(null);
  }, [request?.id]);

  if (!request) return null;

  if (request.method === "ui.confirm") {
    const params = request.params as { title: string; details: string; operationType: string };
    const approve = () => onResolve(request, { approved: true });
    const reject = () => onResolve(request, { approved: false });
    return (
      <Modal
        open
        size="md"
        title={params.title || "Approve operation"}
        subtitle="KeylessAgent Core is waiting for your decision."
        onClose={reject}
        headerExtra={<Badge tone="warning"><ShieldAlert size={12} aria-hidden />Core approval gate</Badge>}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={reject}>
              <X size={15} aria-hidden /><span>Reject</span>
            </button>
            <button type="button" className="btn btn-primary" onClick={approve} data-autofocus>
              <Check size={15} aria-hidden /><span>Approve once</span>
            </button>
          </>
        }
      >
        <div className="approval-meta">
          <span>Operation type</span>
          <Badge tone="accent">{params.operationType || "Unknown"}</Badge>
        </div>
        <p className="approval-lead">AXION will not run this operation unless you approve it. Approval applies to this request only.</p>
        <pre className="approval-detail">{params.details}</pre>
      </Modal>
    );
  }

  if (request.method === "ui.ask") {
    const params = request.params as { question: string };
    const submit = () => onResolve(request, answer.trim());
    return (
      <Modal
        open
        size="md"
        title="The agent asked a question"
        subtitle="Your answer is sent back to KeylessAgent Core."
        onClose={() => onResolve(request, "")}
        headerExtra={<Badge tone="info"><MessageSquareText size={12} aria-hidden />Question</Badge>}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => onResolve(request, "")}>Skip</button>
            <button type="button" className="btn btn-primary" onClick={submit} disabled={answer.trim().length === 0}>
              <Check size={15} aria-hidden /><span>Send answer</span>
            </button>
          </>
        }
      >
        <pre className="approval-detail question">{params.question}</pre>
        <label className="field-label" htmlFor="axion-ask-input">Your answer</label>
        <textarea
          id="axion-ask-input"
          className="input textarea"
          rows={4}
          value={answer}
          data-autofocus
          onChange={(event) => setAnswer(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && answer.trim().length > 0) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder="Type your answer…"
        />
        <p className="field-hint">Ctrl+Enter sends the answer.</p>
      </Modal>
    );
  }

  const params = request.params as { title: string; options: Array<{ id: string; label: string; description?: string; isCancel?: boolean }> };
  const choose = (option: { id: string; isCancel?: boolean }) => {
    setChoiceNote(option.id);
    onResolve(request, { selectedId: option.isCancel ? null : option.id, cancelled: Boolean(option.isCancel) });
  };
  return (
    <Modal
      open
      size="md"
      title={params.title || "Choose an option"}
      subtitle="Select one option to continue. ESC cancels the request."
      onClose={() => onResolve(request, { selectedId: null, cancelled: true })}
      headerExtra={<Badge tone="accent">Choice</Badge>}
      footer={
        <button type="button" className="btn btn-ghost" onClick={() => onResolve(request, { selectedId: null, cancelled: true })}>
          Cancel
        </button>
      }
    >
      <div className="choice-list">
        {params.options.map((option, index) => (
          <button
            key={option.id}
            type="button"
            className="choice-item"
            data-autofocus={index === 0 ? true : undefined}
            disabled={choiceNote !== null}
            onClick={() => choose(option)}
          >
            <span className="choice-index">{index + 1}</span>
            <span className="choice-copy">
              <strong>{option.label}</strong>
              {option.description && <small>{option.description}</small>}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
