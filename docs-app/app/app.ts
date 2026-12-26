import Application from '@ember/application'
import compatModules from '@embroider/virtual/compat-modules'
import Resolver from 'ember-resolver'
import loadInitializers from 'ember-load-initializers'
import config from 'docs-app/config/environment'
// The guide's CSS first: it declares the cascade layers, so Joinery's rules win over the guide's.
import './styles/app.css'
// The shared Workbench design, in its layer over the guide's CSS.
import './styles/workbench.css'
// The default theme, for anything outside a preview; each preview sets its own (example.gts).
import '@ember-joinery/ember/tokens.css'
// Every Joinery style, each scoped to the previews that pick it (joinery-css.mjs).
import 'virtual:joinery-styles.css'
// The grid, list and board styles, in the `lattice` layer after `joinery`.
import '@ember-lattice/theme/lattice.css'
// The examples' own layout.
import './styles/examples.css'
// The shared Ember Workbench header and footer (scripts/workbench-footer/footer.mjs writes it).
import './styles/workbench-footer.css'

export default class App extends Application {
  modulePrefix = config.modulePrefix
  podModulePrefix = config.podModulePrefix
  Resolver = Resolver.withModules(compatModules)
}

loadInitializers(App, config.modulePrefix, compatModules)
