import test from 'node:test'
import { check } from '../vmkit/tools/check.mjs'

test('kit files match their lock', () => { check(new URL('../', import.meta.url)) })
