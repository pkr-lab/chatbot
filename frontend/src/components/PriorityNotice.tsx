import { Logo } from "./Logo";

export const PriorityNotice = ({ onConfirm }: { onConfirm: () => void }) => (
  <main className="login pc-gate">
    <div className="form-like" role="alertdialog" aria-labelledby="priority-title" aria-describedby="priority-text">
      <Logo height={40} />
      <h1 id="priority-title">Gut zu wissen</h1>
      <p id="priority-text">
        Andere Dinge haben Vorrang: Der PC arbeitet zuerst für Zammad, die Bilderkennung und andere Abläufe. Plaudi steht hinten an: Antworten können warten
        oder mittendrin pausieren und werden danach fortgesetzt.
      </p>
      <p>
        Plaudi hat keinen Zugriff auf das Internet und kann nur mit dem arbeiten, was es von dir bekommt. Zusätzlich kennt es die
        Wissensdatenbank der DLRG OG Andernach e.V.
      </p>
      <button type="button" className="primary" onClick={onConfirm} autoFocus>
        Verstanden
      </button>
    </div>
  </main>
);
