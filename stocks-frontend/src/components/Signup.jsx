import Guest from './Guest';
import { Link } from 'react-router-dom';
export default function Signup() {
  return (
    <div className="container">
      <section className="card auth">
        <p className="eyebrow">Paper trading</p>
        <h1>Start a practice session</h1>
        <p className="muted mt-4">
          Try a trade with virtual cash and five shares of NOVA. Use fictional details only.
        </p>
        <Guest />
        <Link className="block mt-6 text-blue-600" to="/login">
          Sign in to an existing account
        </Link>
      </section>
    </div>
  );
}
