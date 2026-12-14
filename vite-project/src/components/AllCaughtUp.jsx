import Tala from './Tala.jsx';

/** Tala with her clipboard, for when a list of things to do is empty. */
export default function AllCaughtUp({ title = 'All caught up 🐾', text, size = 110 }) {
  return (
    <div className="caught-up">
      <Tala pose="clipboard" size={size} />
      <strong>{title}</strong>
      {text && <span>{text}</span>}
    </div>
  );
}
