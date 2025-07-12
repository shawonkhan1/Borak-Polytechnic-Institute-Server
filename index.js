const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const { MongoClient, ServerApiVersion } = require("mongodb");
require("dotenv").config();
const { ObjectId } = require("mongodb");

const app = express();
const port = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

const NAME = process.env.BORAK_USER;
const PASS = process.env.BORAK_PASS;

const uri = `mongodb+srv://${NAME}:${PASS}@cluster0.bxti4xw.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

function verifyJWT(req, res, next) {
  const authorization = req.headers.authorization;
  if (!authorization)
    return res.status(401).send({ error: true, message: "Unauthorized" });

  const token = authorization.split(" ")[1];
  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err)
      return res.status(403).send({ error: true, message: "Forbidden access" });
    req.decoded = decoded;
    next();
  });
}

async function run() {
  try {
    const usersCollection = client.db("Borak").collection("users");
    const teacherRequestsCollection = client
      .db("Borak")
      .collection("teacher-requests");

    // login/register user save in database
    app.post("/users", async (req, res) => {
      const user = req.body;
      if (!user.email) {
        return res.status(400).send({ message: "Email is required" });
      }

      const filter = { email: user.email };

      const existingUser = await usersCollection.findOne(filter);

      if (existingUser) {
        const result = await usersCollection.updateOne(filter, {
          $set: { updatedAt: new Date() },
        });
        return res.send({ message: "User updated (only updatedAt)" });
      } else {
        const newUser = {
          name: user.name,
          email: user.email,
          photoURL: user.photoURL || "",
          role: "student",
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        const result = await usersCollection.insertOne(newUser);
        return res.send({ message: "User created" });
      }
    });

    //get user 
    app.get("/users", async (req, res) => {
      try {
        const email = req.query.email;
        let query = {};
        if (email) {
          query.email = email;
        }
        const users = await usersCollection.find(query).toArray();
        res.send(users);
      } catch (error) {
        res.status(500).send({ error: "Failed to fetch users" });
      }
    });

    // usersCollection tke update role in teacher(MongoDB)
    app.patch("/users/role/:email", async (req, res) => {
      const email = req.params.email;
      const newRole = req.body.role;

      if (!newRole) {
        return res.status(400).send({ message: "Role is required" });
      }

      try {
        const result = await usersCollection.updateOne(
          { email: email },
          { $set: { role: newRole, updatedAt: new Date() } }
        );

        if (result.modifiedCount > 0) {
          res.send({ message: "User role updated successfully" });
        } else {
          res.status(404).send({ message: "User not found or role unchanged" });
        }
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to update role" });
      }
    });

    // POST teacher application requests
    app.post("/teacher-requests", async (req, res) => {
      const data = req.body;

      // Basic validation (optional, add more if needed)
      if (
        !data.name ||
        !data.email ||
        !data.title ||
        !data.category ||
        !data.experience
      ) {
        return res.status(400).send({ message: "Missing required fields" });
      }

      // Insert the request into the collection
      const result = await teacherRequestsCollection.insertOne({
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
        status: "pending", // default status, you can update later
      });

      if (result.insertedId) {
        res.status(201).send({
          message: "Request submitted successfully",
          id: result.insertedId,
        });
      } else {
        res.status(500).send({ message: "Failed to submit request" });
      }
    });

    // GET /teacher-requests
    app.get("/teacher-requests", async (req, res) => {
      try {
        const requests = await teacherRequestsCollection.find({}).toArray();
        res.send(requests);
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to fetch teacher requests" });
      }
    });

    app.delete("/teacher-requests/:id", async (req, res) => {
      const id = req.params.id;

      try {
        const result = await teacherRequestsCollection.deleteOne({
          _id: new ObjectId(id),
        });

        if (result.deletedCount > 0) {
          res.send({ message: "Request deleted successfully" });
        } else {
          res.status(404).send({ message: "Request not found" });
        }
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to delete request" });
      }
    });

    await client.db("admin").command({ ping: 1 });
    console.log("MongoDB connected successfully ping1!");
  } catch (error) {
    console.error(error);
  }
}

run().catch(console.dir);

app.listen(port, () => {
  console.log(`Server running on port: ${port}`);
});
