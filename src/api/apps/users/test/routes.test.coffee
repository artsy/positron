_ = require 'underscore'
{ fixtures } = require '../../../test/helpers/db'
sinon = require 'sinon'
rewire = require 'rewire'
routes = rewire '../routes'
{ ObjectId } = require 'mongodb-legacy'
{ db, empty } = require '../../../test/helpers/db'
express = require 'express'
gravity = require('@artsy/antigravity').server

describe 'routes', ->

  beforeEach ->
    @User = routes.__get__ 'User'
    for method in @methods = ['fromAccessToken']
      sinon.stub @User, method

    routes.__set__ 'jwtDecode', sinon.stub().returns('foo')

    @req = { query: {}, body: {}, params: {}, accessToken: 'test-access-token' }
    @res = { send: sinon.stub(), sendError: sinon.stub() }
    @next = sinon.stub()

  afterEach ->
    @User[method].restore() for method in @methods

  describe '#setUser', ->

    it 'fetches and sets a user', ->
      @req.get = -> 'test-access-token'
      routes.setUser @req, @res, @next
      @User.fromAccessToken.args[0][0].should.equal 'test-access-token'
      @User.fromAccessToken.args[0][1] null, u = fixtures().users
      @req.user.name.should.equal u.name

    it '404s when it cant find a user from the token', ->
      @req.get = -> 'test-access-token'
      routes.setUser @req, @res, @next
      @User.fromAccessToken.args[0][0].should.equal 'test-access-token'
      @User.fromAccessToken.args[0][1] null, null
      @res.sendError.called.should.be.ok
      @res.sendError.args[0][0].should.equal 404

    it 'swaps the `me` param with the current user', ->
      @req.query.author_id = 'me'
      @req.get = -> 'test-access-token'
      routes.setUser @req, @res, @next
      @User.fromAccessToken.args[0][0].should.equal 'test-access-token'
      u = _.extend fixtures().users, _id: new ObjectId('5086df098523e60002000012')
      @User.fromAccessToken.args[0][1] null, u
      @req.query.author_id.should.equal u._id.toString()

  describe '#setUser with the real user cache', ->

    beforeEach (done) ->
      @User.fromAccessToken.restore()
      @Model = rewire '../model'
      @Model.__set__ 'ARTSY_URL', 'http://localhost:5000/__gravity'
      @Model.__set__ 'jwtDecode', sinon.stub().returns { partner_ids: [] }
      routes.__set__ 'User', @Model
      app = express()
      app.use '/__gravity', gravity
      empty => @server = app.listen 5000, -> done()

    afterEach (done) ->
      routes.__set__ 'User', @User
      sinon.stub @User, 'fromAccessToken'
      @server.close -> done()

    it 'does not give a forged token with a shared 72-char prefix the cached user', (done) ->
      prefix = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI1OTRkNDUwZmEwOWE2NzU3OTk1NjBkMDIiLCJzYWx'
      realReq = { query: {}, body: {}, params: {}, accessToken: prefix + 'real-payload.real-signature' }
      routes.setUser realReq, @res, (err) =>
        return done err if err
        # Mark the cached row so it can be told apart from the Gravity-sourced user
        db.collection('users').updateMany {}, { $set: { name: 'Cached Real User', type: 'CachedType' } }, (err) =>
          return done err if err
          forgedReq = { query: {}, body: {}, params: {}, accessToken: prefix + 'forged-payload.' }
          routes.setUser forgedReq, @res, (err) ->
            return done err if err
            forgedReq.user.name.should.equal 'Craig Spaeth'
            forgedReq.user.type.should.not.equal 'CachedType'
            done()
