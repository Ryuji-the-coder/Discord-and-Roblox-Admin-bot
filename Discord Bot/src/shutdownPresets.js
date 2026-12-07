'use strict';

/**
 * Ready-made messages for restarting game servers. Players see the chosen one
 * with a countdown, then the server closes and they rejoin a fresh one.
 * Change the wording here if you like (keep each under 200 characters).
 */
const SHUTDOWN_PRESETS = [
  { key: 'update', label: 'New update', text: "We've just released an update! The server will restart. Please rejoin to get the newest version." },
  { key: 'restart', label: 'Quick restart', text: 'This server is restarting. Please rejoin in a moment.' },
  { key: 'maintenance', label: 'Maintenance', text: 'The cafe is closing for quick maintenance. Please rejoin in a few minutes.' },
  { key: 'bug', label: 'Bug fix', text: "We're fixing a bug. The server will restart. Please rejoin straight after." },
  { key: 'lag', label: 'Fixing lag', text: "We're restarting the server to fix lag. Please rejoin for a smoother game." },
  { key: 'event', label: 'Event starting', text: 'The cafe is getting ready for an event! Please rejoin to take part.' },
  { key: 'shift', label: 'Shift change', text: 'Shift change! The server will restart. Please rejoin to start the new shift.' },
  { key: 'closing', label: 'Closing for now', text: 'The cafe is closing for now. Thanks for visiting, see you soon!' },
  { key: 'emergency', label: 'Emergency', text: 'Emergency restart. Please rejoin in a moment.' },
];

const COUNTDOWNS = [5, 10, 15, 30, 60];
const DEFAULT_COUNTDOWN = 10;

module.exports = { SHUTDOWN_PRESETS, COUNTDOWNS, DEFAULT_COUNTDOWN };
