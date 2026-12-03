import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <div className="page stack">
      <h1>Page not found</h1>
      <p className="muted">There is nothing at this address.</p>
      <Link to="/" className="btn btn-primary">Back to problems</Link>
    </div>
  )
}
