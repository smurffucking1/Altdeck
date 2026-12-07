import assert from 'node:assert/strict'
import { parseLoginBody } from '../src/main/roblox/loginBody.ts'

assert.deepEqual(parseLoginBody(JSON.stringify({ ctype: 'Username', cvalue: 'alice', password: 'hunter2' })), {
  username: 'alice',
  password: 'hunter2'
})

assert.deepEqual(parseLoginBody('username=bob&password=s3cret%21'), {
  username: 'bob',
  password: 's3cret!'
})

assert.deepEqual(parseLoginBody('cvalue=carol&password=pass+word'), {
  username: 'carol',
  password: 'pass word'
})

assert.deepEqual(parseLoginBody(JSON.stringify({ username: 'dave' })), {
  username: 'dave',
  password: ''
})

assert.deepEqual(parseLoginBody('not-a-body'), {
  username: '',
  password: ''
})

assert.equal(parseLoginBody(`username=${'a'.repeat(200)}`).username.length, 80)

console.log('login body parser OK')
