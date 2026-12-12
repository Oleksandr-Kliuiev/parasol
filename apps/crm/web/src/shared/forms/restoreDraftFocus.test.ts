import { afterEach, expect, it, vi } from 'vitest';
import { restoreDraftFocus } from './restoreDraftFocus';

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

function stay() {
  vi.useFakeTimers();
  const keep = document.createElement('button');
  const comment = document.createElement('textarea');
  const project = document.createElement('input');
  document.body.append(comment, project, keep);
  keep.focus();
  restoreDraftFocus(comment);
  return { keep, comment, project };
}

it('does not take input away from a new field after Keep editing', () => {
  const { project } = stay();
  project.focus();
  vi.advanceTimersByTime(350);
  expect(project).toHaveFocus();
});

it('returns to the last edit when the confirmation leaves focus on the page', () => {
  const { keep, comment } = stay();
  keep.remove();
  vi.advanceTimersByTime(20);
  expect(comment).toHaveFocus();
  comment.blur();
  vi.advanceTimersByTime(330);
  expect(comment).toHaveFocus();
});
