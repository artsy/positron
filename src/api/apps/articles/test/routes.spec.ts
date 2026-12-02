import { ObjectId } from "mongodb"
import rewire from "rewire"
import sinon from "sinon"
import { extend } from "underscore"
const { fixtures } = require("../../../test/helpers/db.coffee")
const routes = rewire("../routes.coffee")

describe("routes", () => {
  let req
  let res
  let next
  let methods
  let Article
  let User
  beforeEach(() => {
    Article = routes.__get__("Article")
    User = routes.__get__("User")
    for (const method of Array.from(
      (methods = ["where", "save", "destroy", "find", "countsByArtist"])
    )) {
      sinon.stub(Article, method)
    }
    req = {
      query: {},
      body: {},
      params: {},
      get: {},
      user: extend({}, fixtures().users, {
        _id: new ObjectId("5086df098523e60002000012"),
      }),
    }
    res = { send: sinon.stub(), sendError: sinon.stub() }
    next = sinon.stub()
  })

  afterEach(() => {
    Array.from(methods).map((method: string) => Article[method].restore())
  })

  describe("#index", () => {
    it("sends a list of published articles by author", () => {
      req.query.author_id = req.user._id = "fooid"
      req.query.published = "true"
      routes.index(req, res, next)
      Article.where.args[0][0].author_id.should.equal(req.user._id)
      Article.where.args[0][1](null, {
        total: 10,
        count: 1,
        results: [fixtures().articles],
      })
      res.send.args[0][0].results[0].title.should.containEql("Top Ten")
    })

    it("returns an error if channel_id is not provided for unpublished", () => {
      req.query.published = "false"
      routes.index(req, res, next)
      res.sendError.args[0][0].should.equal(401)
      res.sendError.args[0][1].should.containEql(
        "Must pass channel_id to view unpublished articles"
      )
    })

    it("denies unpublished articles to non channel members", () => {
      User.hasChannelAccess = sinon.stub().returns(false)
      req.query.published = "false"
      req.query.channel_id = "123456"
      routes.index(req, res, next)
      res.sendError.args[0][0].should.equal(401)
      res.sendError.args[0][1].should.containEql(
        "Must be a member of this channel"
      )
    })

    const unpublishedQueries = [
      { published: "False" },
      { published: "FALSE" },
      { published: "fAlSe" },
      { scheduled: "True" },
      { scheduled: "TRUE" },
    ]
    unpublishedQueries.forEach(query => {
      it(`requires channel_id for ${JSON.stringify(query)}`, () => {
        req.query = { ...query }
        routes.index(req, res, next)
        res.sendError.args[0][0].should.equal(401)
        res.sendError.args[0][1].should.containEql(
          "Must pass channel_id to view unpublished articles"
        )
        Article.where.called.should.equal(false)
      })

      it(`requires channel access for ${JSON.stringify(query)}`, () => {
        User.hasChannelAccess = sinon.stub().returns(false)
        req.query = { ...query, channel_id: "123456" }
        routes.index(req, res, next)
        res.sendError.args[0][0].should.equal(401)
        res.sendError.args[0][1].should.containEql(
          "Must be a member of this channel"
        )
        Article.where.called.should.equal(false)
      })
    })

    it("allows published=False for a channel member", () => {
      User.hasChannelAccess = sinon.stub().returns(true)
      req.query = { published: "False", channel_id: "123456" }
      routes.index(req, res, next)
      res.sendError.called.should.equal(false)
      Article.where.called.should.equal(true)
    })

    it("allows unpublished for a channel member", () => {
      User.hasChannelAccess = sinon.stub().returns(true)
      req.query.published = "false"
      req.query.channel_id = "123456"
      routes.index(req, res, next)
      Article.where.args[0][1](null, {
        total: 10,
        count: 1,
        results: [fixtures().articles],
      })
      res.send.args[0][0].results[0].title.should.containEql("Top Ten")
    })
  })

  describe("#counts", () => {
    it("sends a map of per-artist article counts", () => {
      req.query.artist_ids = ["a", "b"]
      routes.counts(req, res, next)
      Article.countsByArtist.args[0][0].artist_ids.should.eql(["a", "b"])
      Article.countsByArtist.args[0][1](null, { a: 3, b: 0 })
      res.send.args[0][0].should.eql({ a: 3, b: 0 })
    })

    it("wraps a single artist_id into an array", () => {
      req.query.artist_ids = "a"
      routes.counts(req, res, next)
      Article.countsByArtist.args[0][0].artist_ids.should.eql(["a"])
    })

    it("defaults to published and non-editorial", () => {
      req.query.artist_ids = ["a"]
      routes.counts(req, res, next)
      Article.countsByArtist.args[0][0].published.should.equal(true)
      Article.countsByArtist.args[0][0].in_editorial_feed.should.equal(false)
    })

    it("passes in_editorial_feed through", () => {
      req.query.artist_ids = ["a"]
      req.query.in_editorial_feed = "true"
      routes.counts(req, res, next)
      Article.countsByArtist.args[0][0].in_editorial_feed.should.equal(true)
    })

    it("passes biography through", () => {
      req.query.artist_ids = ["a"]
      req.query.biography = "true"
      routes.counts(req, res, next)
      Article.countsByArtist.args[0][0].biography.should.equal(true)
    })

    it("rejects more than the max number of artist_ids", () => {
      req.query.artist_ids = Array.from({ length: 501 }, (_x, i) => String(i))
      routes.counts(req, res, next)
      res.sendError.args[0][0].should.equal(400)
      Article.countsByArtist.called.should.equal(false)
    })
  })

  describe("#show", () => {
    it("sends a single article", () => {
      req.article = fixtures().articles
      routes.show(req, res)
      res.send.args[0][0].title.should.containEql("Top Ten")
    })

    it("throws a 404 for articles from non channel members", () => {
      User.hasChannelAccess = sinon.stub().returns(false)
      req.user.type = "User"
      req.article = extend({}, fixtures().articles, {
        published: false,
        channel_id: new ObjectId("4d8cd73191a5c50ce210002a"),
      })
      routes.show(req, res, next)
      res.sendError.args[0][0].should.equal(404)
    })
  })

  describe("#create", () => {
    it("creates an article with data", () => {
      User.hasChannelAccess = sinon.stub().returns(true)
      req.body.title = "Foo Bar"
      routes.create(req, res)
      Article.save.args[0][3](null, fixtures().articles)
      res.send.args[0][0].title.should.containEql("Top Ten")
    })

    it("does not let the body choose an existing article to overwrite", () => {
      User.hasChannelAccess = sinon.stub().returns(true)
      req.body = {
        id: "5086df098523e60002000c01",
        _id: "5086df098523e60002000c01",
        title: "Foo Bar",
      }
      routes.create(req, res)
      const saved = Article.save.args[0][0]
      saved.should.not.have.property("id")
      saved.should.not.have.property("_id")
      saved.title.should.equal("Foo Bar")
    })
  })

  describe("#update", () => {
    const channelA = "5086df098523e60002000a01"
    const channelB = "5086df098523e60002000b01"
    const otherArticleId = "5086df098523e60002000c01"
    // Captured at load: earlier tests replace User.hasChannelAccess for good
    const realHasChannelAccess = routes.__get__("User").hasChannelAccess

    // Stubbed membership: the logged in user belongs to the given channels
    const memberOf = (...channels) => {
      User.hasChannelAccess = sinon.spy((_user, channelId) =>
        channels.includes(channelId && channelId.toString())
      )
    }

    beforeEach(() => {
      req.article = {
        _id: new ObjectId("5086df098523e60002000d01"),
        channel_id: new ObjectId(channelA),
      }
      req.body = { title: "Foo Bar" }
    })

    afterEach(() => {
      User.hasChannelAccess = realHasChannelAccess
    })

    it("denies a member of another channel and does not save", () => {
      memberOf(channelB)
      req.body = { title: "overwritten", channel_id: channelB }
      routes.update(req, res, next)
      res.sendError.args[0][0].should.equal(401)
      res.sendError.args[0][1].should.equal("Unauthorized")
      Article.save.called.should.be.false()
    })

    it("saves for a member of the stored channel, bound to the URL article", () => {
      memberOf(channelA)
      routes.update(req, res, next)
      User.hasChannelAccess.args[0][1].toString().should.equal(channelA)
      Article.save.args[0][0].id.should.equal(req.article._id.toString())
      Article.save.args[0][0].title.should.equal("Foo Bar")
      Article.save.args[0][3](null, fixtures().articles)
      res.send.args[0][0].title.should.containEql("Top Ten")
    })

    it("authorizes partner_channel_id articles against the stored value", () => {
      memberOf(channelB)
      req.article = {
        _id: new ObjectId("5086df098523e60002000d01"),
        partner_channel_id: new ObjectId(channelA),
      }
      routes.update(req, res, next)
      res.sendError.args[0][0].should.equal(401)
      Article.save.called.should.be.false()
    })

    it("denies a member of the stored channel moving it to a non-member channel", () => {
      memberOf(channelA)
      req.body = { channel_id: channelB }
      routes.update(req, res, next)
      res.sendError.args[0][0].should.equal(401)
      Article.save.called.should.be.false()
    })

    it("denies a non-member partner_channel_id target", () => {
      memberOf(channelA)
      req.body = { partner_channel_id: channelB }
      routes.update(req, res, next)
      res.sendError.args[0][0].should.equal(401)
      Article.save.called.should.be.false()
    })

    it("allows a member of both channels to move the article", () => {
      memberOf(channelA, channelB)
      req.body = { channel_id: channelB }
      routes.update(req, res, next)
      res.sendError.called.should.be.false()
      Article.save.args[0][0].channel_id.should.equal(channelB)
      Article.save.args[0][0].id.should.equal(req.article._id.toString())
    })

    it("overwrites a body id that points at another article", () => {
      memberOf(channelA)
      req.body = { id: otherArticleId, title: "Foo Bar" }
      routes.update(req, res, next)
      Article.save.args[0][0].id.should.equal(req.article._id.toString())
      req.body.id.should.equal(otherArticleId)
    })

    it("allows an admin", () => {
      User.hasChannelAccess = realHasChannelAccess
      req.user.type = "Admin"
      req.user.channel_ids = []
      req.body = { channel_id: channelB }
      routes.update(req, res, next)
      res.sendError.called.should.be.false()
      Article.save.args[0][0].id.should.equal(req.article._id.toString())
    })

    it("denies a non-admin when the stored article has no channel", () => {
      User.hasChannelAccess = realHasChannelAccess
      req.user.type = "User"
      req.user.channel_ids = []
      req.article = { _id: new ObjectId("5086df098523e60002000d01") }
      routes.update(req, res, next)
      res.sendError.args[0][0].should.equal(401)
      Article.save.called.should.be.false()
    })
  })

  describe("#delete", () =>
    it("deletes an existing article", () => {
      req.article = fixtures().articles
      routes.delete(req, res)
      Article.destroy.args[0][1]()
      res.send.args[0][0].title.should.containEql("Top Ten")
    }))

  describe("#find", () => {
    it("looks for an article and attaches it to req", () => {
      req.params.id = "foo"
      routes.find(req, res, next)
      Article.find.args[0][0].should.equal("foo")
      Article.find.args[0][1](
        null,
        extend(fixtures().articles, {
          title: "foo to the baz",
          author_id: req.user._id,
        })
      )
      req.article.title.should.equal("foo to the baz")
      next.called.should.be.ok
    })

    it("shows published articles", () => {
      routes.find(req, res, next)
      Article.find.args[0][1](
        null,
        extend(fixtures().articles, {
          author_id: new ObjectId("4d8cd73191a5c50ce210002a"),
          published: true,
          title: "Andy Foobar and The Gang",
        })
      )
      res.sendError.called.should.not.be.ok
      req.article.title.should.equal("Andy Foobar and The Gang")
    })

    it("shows unpublished articles to admins", () => {
      req.user.type = "Admin"
      routes.find(req, res, next)
      Article.find.args[0][1](
        null,
        extend(fixtures().articles, {
          author_id: new ObjectId("4d8cd73191a5c50ce210002a"),
          published: false,
          title: "Andy Foobar and The Gang",
        })
      )
      req.article.title.should.equal("Andy Foobar and The Gang")
    })
  })
})
