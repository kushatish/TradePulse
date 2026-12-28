export default function Feedback({ loading, error, retry }) {
  if (loading)
    return (
      <div className="loading" role="status">
        <span aria-hidden="true" className="skeleton" />
        Loading your workspace…
      </div>
    );
  if (error)
    return (
      <div className="notice error" role="alert">
        {error}
        {retry && (
          <button className="btn secondary" onClick={retry}>
            Retry
          </button>
        )}
      </div>
    );
  return null;
}
