import { useState } from "react";
import type { AuthUser } from "../types";
import { FeedbackList } from "./FeedbackList";
import { Modal } from "./Modal";
import { UserAdmin } from "./UserAdmin";

type Tab = "feedback" | "users";

const tabs: { id: Tab; label: string }[] = [
  { id: "feedback", label: "Negative Antworten" },
  { id: "users", label: "Zugriff" },
];

export const AdminPanel = ({ user, onClose }: { user: AuthUser; onClose: () => void }) => {
  const [tab, setTab] = useState<Tab>("feedback");

  return (
    <Modal title="Admin-Panel" wide onClose={onClose}>
      <div className="tabs" role="tablist">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {tab === "feedback" ? <FeedbackList /> : <UserAdmin user={user} />}
    </Modal>
  );
};
