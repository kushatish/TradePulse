import { Link } from 'react-router-dom';
import useResource from '../hooks/useResource';
import Feedback from './Feedback';
export default function SuccessPage() {
  const history = useResource('/payment/history', 5000);
  return (
    <div className="container">
      <section className="card auth">
        <p className="eyebrow">Checkout returned</p>
        <h1 className="!text-3xl">Check your wallet.</h1>
        <p className="muted leading-7 mt-4">
          Your balance updates after the signed payment webhook confirms the checkout. Returning to
          this page alone does not confirm payment.
        </p>
        <Feedback loading={history.loading} error={history.error} retry={history.refresh} />
        <Link className="btn mt-6" to="/dashboard/wallet">
          View wallet and payment status
        </Link>
      </section>
    </div>
  );
}
