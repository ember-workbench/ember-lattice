import Application from 'test-app/app'
import config from 'test-app/config/environment'
import * as QUnit from 'qunit'
import { setApplication } from '@ember/test-helpers'
import { setup } from 'qunit-dom'
import { install } from '@harnessed-ts/qunit'
import '@harnessed-ts/should/register'
import './helpers/grid-size.css'
import { start as qunitStart, setupEmberOnerrorValidation } from 'ember-qunit'

// The harnessed matchers, once for all test files.
install(QUnit)

export function start() {
  setApplication(Application.create(config.APP))
  setup(QUnit.assert)
  setupEmberOnerrorValidation()
  qunitStart()
}
