import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorId: null };
  }

  static getDerivedStateFromError() {
    return { hasError: true, errorId: `FL-${crypto.randomUUID()}` };
  }

  componentDidCatch(error, info) {
    console.error('FlowLedger UI error', { error, componentStack: info.componentStack, errorId: this.state.errorId });
    this.props.onError?.(error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center p-6">
        <h1 className="text-2xl font-bold text-gray-900">FlowLedger encountered an error</h1>
        <p className="mt-3 text-sm text-gray-600">The current screen could not continue. Your last server-confirmed records remain in the company database.</p>
        <p className="mt-2 text-xs text-gray-500">Reference: {this.state.errorId}</p>
        <button onClick={() => window.location.reload()} className="mt-5 rounded-lg bg-blue-700 p-3 font-semibold text-white">Reload FlowLedger</button>
      </main>;
    }
    return this.props.children;
  }
}
