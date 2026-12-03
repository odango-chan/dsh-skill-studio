// Dynamic Client factory for the DSH 0.2.3-alpha.3 ModuleLoader.
window.__ModuleLoader__.load({
  id: '@odango-chan/dsh-skill-studio-client',
  factory(require) {
    const { createElement } = require('react');
    const panelId = 'dsh-skill-studio';

    function Panel() {
      return createElement('section', null, createElement('h1', null, 'CA Author'));
    }

    function PanelIcon() {
      return createElement('span', { 'aria-hidden': true }, 'CA');
    }

    function apply(ctx) {
      ctx.effect(function* () {
        yield ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: panelId,
        }, Panel));

        yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: panelId,
          label: 'CA Author',
        }, PanelIcon));
      });
    }

    return { name: 'ca-author-poc-panel', inject: ['slots'], apply };
  },
});
