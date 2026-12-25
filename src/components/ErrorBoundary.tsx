import { Component, type ReactNode } from "react";

interface Props {
  /** What failed, such as “This page”. */
  what: string;
  children: ReactNode;
}

/** Keeps a mistake in one part from taking the whole window with it. */
export class ErrorBoundary extends Component<Props, { message: string | null }> {
  state = { message: null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <div className="notice" role="alert">
        <p>{this.props.what} could not be shown. {this.state.message}</p>
        <button type="button" className="button" onClick={() => this.setState({ message: null })}>Try again</button>
      </div>
    );
  }
}
