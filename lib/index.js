/* Copyright (c) 2014-2026 Richard Rodger, MIT License */
'use strict'

var _ = require('lodash')
var Redis = require('redis')

module.exports = function (options) {
  var seneca = this
  var plugin = 'redis-transport'

  var so = seneca.options()

  options = seneca.util.deep(
    {
      redis: {
        timeout: so.timeout ? so.timeout - 555 : 22222,
        type: 'redis',
        host: 'localhost',
        port: 6379
      }
    },
    so.transport,
    options)

  var tu = seneca.export('transport/utils')

  // Seneca 4 has no network transport in core, and its core transport/utils
  // export lacks the helpers used here; they come from @seneca/transport.
  if (!tu || 'function' !== typeof tu.make_client) {
    throw new Error(plugin + ': load @seneca/transport before this plugin, ' +
      "for example seneca.use('@seneca/transport').use('@seneca/redis-pubsub-transport')")
  }

  var close_pattern = 'sys:seneca,cmd:close'

  seneca.add({role: 'transport', hook: 'listen', type: 'redis'}, hook_listen_redis)
  seneca.add({role: 'transport', hook: 'client', type: 'redis'}, hook_client_redis)

  function hook_listen_redis (args, done) {
    var seneca = this
    var type = args.type
    var listen_options = seneca.util.clean(_.extend({}, options[type], args))

    // if Redis url is provided use it instead for production secure redis server
    var redis_in = listen_options.url ? Redis.createClient({url: listen_options.url}) : Redis.createClient(listen_options.port, listen_options.host)
    var redis_out = listen_options.url ? Redis.createClient({url: listen_options.url}) : Redis.createClient(listen_options.port, listen_options.host)

    handle_events(redis_in)
    handle_events(redis_out)

    redis_in.on('message', function (channel, msgstr) {
      var restopic = channel.replace(/_act$/, '_res')
      var data = tu.parseJSON(seneca, 'listen-' + type, msgstr)

      tu.handle_request(seneca, data, listen_options, function (out) {
        if (out == null) return
        var outstr = tu.stringifyJSON(seneca, 'listen-' + type, out)
        redis_out.publish(restopic, outstr)
      })
    })

    // Redis delivers a published message only to the connections that are
    // subscribed when it arrives, so the listener is ready once Redis has
    // confirmed every subscription, not when they are sent.
    var pending = 1
    var listen_err = null

    function subscribed (err) {
      listen_err = listen_err || err || null
      if (0 === --pending) {
        if (!listen_err) seneca.log.info('listen', 'open', listen_options, seneca)
        done(listen_err)
      }
    }

    tu.listen_topics(seneca, args, listen_options, function (topic) {
      seneca.log.debug('listen', 'subscribe', topic + '_act', listen_options, seneca)
      pending++
      redis_in.subscribe(topic + '_act', subscribed)
    })

    seneca.add(close_pattern, function (close_args, done) {
      var closer = this

      redis_in.quit()
      redis_out.quit()
      closer.prior(close_args, done)
    })

    subscribed()
  }

  function hook_client_redis (args, clientdone) {
    var seneca = this
    var type = args.type
    var client_options = seneca.util.clean(_.extend({}, options[type], args))

    tu.make_client(make_send, client_options, clientdone)

    function make_send (spec, topic, send_done) {
      // if Redis url is provided use it instead for production secure redis server
      var redis_in = client_options.url ? Redis.createClient({url: client_options.url}) : Redis.createClient(client_options.port, client_options.host)
      var redis_out = client_options.url ? Redis.createClient({url: client_options.url}) : Redis.createClient(client_options.port, client_options.host)

      handle_events(redis_in)
      handle_events(redis_out)

      redis_in.on('message', function (channel, msgstr) {
        var input = tu.parseJSON(seneca, 'client-' + type, msgstr)
        tu.handle_response(seneca, input, client_options)
      })

      seneca.add(close_pattern, function (close_args, done) {
        var closer = this

        redis_in.quit()
        redis_out.quit()
        closer.prior(close_args, done)
      })

      // A reply is published once, so the client sends only after Redis has
      // confirmed its subscription to the replies. A pinned client gets here
      // at the first message of a topic, and would otherwise lose its reply.
      seneca.log.debug('client', 'subscribe', topic + '_res', client_options, seneca)
      redis_in.subscribe(topic + '_res', function (err) {
        if (err) return send_done(err)

        send_done(null, function (args, done) {
          var outmsg = tu.prepare_request(this, args, done)
          var outstr = tu.stringifyJSON(seneca, 'client-' + type, outmsg)

          redis_out.publish(topic + '_act', outstr)
        })
      })
    }
  }

  function handle_events (redisclient) {
    // Die if you can't connect initially
    redisclient.on('ready', function () {
      redisclient.on('error', function (err) {
        seneca.log.error('transport', 'redis', err)
      })
    })
  }

  return {
    name: plugin
  }
}
