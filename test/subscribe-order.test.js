/* Copyright (c) 2026 Richard Rodger and other contributors, MIT License */
'use strict'

// Redis gives a published message only to the connections that are
// subscribed when it arrives. These tests hold back every SUBSCRIBE, as a
// busy machine or a slow network can, so a listener that reports ready, or
// a client that sends, before its subscription is confirmed loses the
// message, and the action times out.

var { describe, it, before, after } = require('node:test')
var Assert = require('node:assert/strict')
var Redis = require('redis')
var Seneca = require('seneca')
var Support = require('./support')

var DELAY = 333
var subscribe = Redis.RedisClient.prototype.subscribe

function make_seneca () {
  return Seneca({ log: 'silent', timeout: 3333 })
    .use('@seneca/transport')
    .use(require('..'))
}

function service_plugin () {
  this.add('order:1', function (msg, reply) { reply({ x: 'o1-' + msg.y }) })
  this.add('role:c,cmd:1', function (msg, reply) { reply({ x: 'c1-' + msg.y }) })
}

function pair (client_conn, msg, expected, fin) {
  var service = make_seneca()
    .use(service_plugin)
    .listen(Support.conn())
    .listen(Support.conn({ pin: { role: 'c', cmd: '*' } }))

  service.ready(function () {
    var client = make_seneca().client(client_conn)
    client.ready(function () {
      client.act(msg, function (err, out) {
        client.close(function () {
          service.close(function () {
            if (err) return fin(err)
            try {
              Assert.deepEqual(out, expected)
            } catch (e) {
              return fin(e)
            }
            fin()
          })
        })
      })
    })
  })
}

function cb (fn) {
  return function () {
    return new Promise(function (resolve, reject) {
      fn(function (err) { err ? reject(err) : resolve() })
    })
  }
}

describe('subscribe-order', function () {
  before(function () {
    Redis.RedisClient.prototype.subscribe = function () {
      var self = this
      var args = arguments
      setTimeout(function () { subscribe.apply(self, args) }, DELAY)
    }
  })

  after(function () {
    Redis.RedisClient.prototype.subscribe = subscribe
  })

  it('listen-ready-when-subscribed', cb(function (fin) {
    pair(Support.conn(), 'order:1,y:A', { x: 'o1-A' }, fin)
  }))

  it('pin-client-first-message', cb(function (fin) {
    pair(Support.conn({ pin: { role: 'c', cmd: '*' } }),
      'role:c,cmd:1,y:B', { x: 'c1-B' }, fin)
  }))
})
