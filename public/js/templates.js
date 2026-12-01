// Starter templates. Each is a Quill Delta that uses only the formats the server accepts.
(function () {
  'use strict';

  const text = (insert, attributes) => (attributes ? { insert, attributes } : { insert });
  const h = (level, value) => [text(value), text('\n', { header: level })];
  const p = (value = '') => [text(`${value}\n`)];
  const field = (label, value) => [text(`${label}: `, { bold: true }), text(`${value}\n`)];
  const list = (type, ...items) => items.flatMap((item) => [text(item), text('\n', { list: type })]);
  const delta = (...blocks) => ({ ops: blocks.flat() });

  const TEMPLATES = [
    {
      id: 'meeting',
      title: 'Meeting notes',
      description: 'Agenda, decisions, actions',
      icon: 'calendar',
      tone: 'color-5',
      content: delta(
        h(1, 'Meeting notes'),
        field('Date', ''),
        field('Attendees', ''),
        h(2, 'Agenda'),
        list('ordered', 'Review last week’s actions', 'Main topic', 'Open questions'),
        h(2, 'Decisions'),
        list('bullet', 'Decision and the reason for it'),
        h(2, 'Action items'),
        list('bullet', 'Owner: task and due date'),
      ),
    },
    {
      id: 'brief',
      title: 'Project brief',
      description: 'Problem, goals, scope',
      icon: 'target',
      tone: 'color-3',
      content: delta(
        h(1, 'Project brief'),
        h(2, 'Problem'),
        p('What are we solving, and for whom?'),
        h(2, 'Goals'),
        list('bullet', 'Measurable outcome', 'Second outcome'),
        h(2, 'Scope'),
        h(3, 'In scope'),
        list('bullet', 'First deliverable'),
        h(3, 'Out of scope'),
        list('bullet', 'What we are deliberately not doing'),
        h(2, 'Timeline'),
        list('ordered', 'Design', 'Build', 'Launch'),
      ),
    },
    {
      id: 'weekly',
      title: 'Weekly update',
      description: 'Wins, blockers, next steps',
      icon: 'chart',
      tone: 'color-2',
      content: delta(
        h(1, 'Weekly update'),
        p('One sentence on how the week went.'),
        h(2, 'Wins'),
        list('bullet', 'Something that shipped'),
        h(2, 'Blockers'),
        list('bullet', 'What is stuck and what would unblock it'),
        h(2, 'Next week'),
        list('ordered', 'Top priority'),
      ),
    },
  ];

  window.DocFlow = Object.assign(window.DocFlow || {}, { TEMPLATES });
})();
