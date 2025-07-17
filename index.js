const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const { MongoClient, ServerApiVersion, Admin } = require("mongodb");
require("dotenv").config();
const { ObjectId } = require("mongodb");
const admin = require("firebase-admin");
const app = express();
const port = process.env.PORT || 5000;



const decodedkey = Buffer.from(process.env.FB_SERVICE_KEY,"base64").toString('utf8')

// firebase service account key
const serviceAccount = JSON.parse(decodedkey);
// const serviceAccount = require("./firebase.json");


admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});






app.use(cors({origin: ["https://bejewelled-strudel-e37f3d.netlify.app","http://localhost:5173"],credentials:true }));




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


// jwt 
const verifyWebToken = async(req, res,next) => {
   const authHeader = req.headers.authorization;  
  if(!authHeader){
    return res.status(401).send({message: "unauthorized access"})
  }
  const token = authHeader.split(' ')[1];
  if(!token){
    return res.status(401).send({message: "unauthorized access"})

  }
  // verify token
  try{
  const decoded = await admin.auth().verifyIdToken(token)
  req.decoded = decoded;
  next()
  }
  catch(error){
    return res.status(403).send({message: "forbiden access"})
  }

}




async function run() {
  try {
    const usersCollection = client.db("Borak").collection("users");

    const teacherRequestsCollection = client
      .db("Borak")
      .collection("teacher-requests");

    const classesCollection = client.db("Borak").collection("classes");

    const assignmentsCollection = client.db("Borak").collection("assignments");

    const enrollmentsCollection = client.db("Borak").collection("enrollments");

    const teachingEvaluationsCollection = client
      .db("Borak")
      .collection("teaching-evaluations");

    const eventsCollection = client.db("Borak").collection("events");

    const paymentsCollection = client.db("Borak").collection("payments");

    // stripe key
    const stripe = require("stripe")(process.env.PAYMENT_GATWAY_KEY);



    // Create Payment Intent API
    app.post("/create-payment-intent", async (req, res) => {
      const { price } = req.body;

      if (!price || typeof price !== "number") {
        return res.status(400).send({ message: "Invalid price" });
      }

      try {
        const paymentIntent = await stripe.paymentIntents.create({
          amount: price * 100, // stripe amount in cents
          currency: "usd", // or 'bdt' if applicable
          payment_method_types: ["card"],
        });

        res.send({
          clientSecret: paymentIntent.client_secret,
        });
      } catch (error) {
        console.error("Payment intent error:", error);
        res.status(500).send({ message: "Payment Intent creation failed" });
      }
    });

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
    app.get("/users",   async (req, res) => {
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
    app.patch("/users/role/:email",  async (req, res) => {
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

    // get teacher req in paginaton
    app.get("/teacher-requests",  async (req, res) => {
      try {
        let { page = 1, limit = 5, category = "" } = req.query;
        page = parseInt(page);
        limit = parseInt(limit);

        const query = {
          status: { $ne: "approved" },
        };

        if (category) {
          query.category = { $regex: category, $options: "i" };
        }

        const total = await teacherRequestsCollection.countDocuments(query);

        const requests = await teacherRequestsCollection
          .find(query)
          .skip((page - 1) * limit)
          .limit(limit)
          .sort({ createdAt: -1 })
          .toArray();

        res.json({
          requests,
          currentPage: page,
          totalPages: Math.ceil(total / limit),
          totalRequests: total,
        });
      } catch (error) {
        console.error("Error fetching teacher requests:", error);
        res.status(500).json({ message: "Failed to fetch teacher requests" });
      }
    });

    // teacher requst reject and role is rejected
    app.patch("/teacher-requests/reject/:email",  async (req, res) => {
      const email = req.params.email;

      try {
        // Optionally update user role to "student" or keep unchanged
        const userUpdateResult = await usersCollection.updateOne(
          { email },
          { $set: { role: "student" } } // যদি চাও
        );

        // Update teacher request status to "rejected"
        const requestUpdateResult = await teacherRequestsCollection.updateOne(
          { email },
          { $set: { status: "rejected" } }
        );

        if (
          userUpdateResult.modifiedCount > 0 ||
          requestUpdateResult.modifiedCount > 0
        ) {
          res.send({ message: "Request rejected and role updated." });
        } else {
          res.status(404).send({ message: "User or request not found." });
        }
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error during rejection." });
      }
    });

    //  Approve teacher request and set role to "teacher"
    app.patch("/teacher-requests/status/:email",  async (req, res) => {
      const email = req.params.email;

      try {
        // Update user role to "teacher"
        const userUpdateResult = await usersCollection.updateOne(
          { email },
          { $set: { role: "teacher" } }
        );

        // Update teacher request status to "approved"
        const requestUpdateResult = await teacherRequestsCollection.updateOne(
          { email },
          { $set: { status: "approved" } }
        );

        if (
          userUpdateResult.modifiedCount > 0 ||
          requestUpdateResult.modifiedCount > 0
        ) {
          res.send({ message: "Request approved and role updated." });
        } else {
          res.status(404).send({ message: "User or request not found." });
        }
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error during approval." });
      }
    });

    // Teacher added class API
    app.post("/classes", async (req, res) => {
      const newClass = req.body;

      if (
        !newClass.title ||
        !newClass.name ||
        !newClass.email ||
        !newClass.price ||
        !newClass.image
      ) {
        return res.status(400).send({ message: "Missing required fields" });
      }

      newClass.createdAt = new Date();
      newClass.updatedAt = new Date();
      newClass.status = newClass.status || "pending";

      const result = await classesCollection.insertOne(newClass);

      if (result.insertedId) {
        res.status(201).send({
          insertedId: result.insertedId,
          message: "Class added successfully",
        });
      } else {
        res.status(500).send({ message: "Failed to add class" });
      }
    });

    // GET pending classes and pegination
    app.get("/classes",  async (req, res) => {
      try {
        const status = req.query.status; // e.g. pending, accepted
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 6;
        const skip = (page - 1) * limit;

        const query = {};
        if (status) {
          query.status = status;
        }

        const total = await classesCollection.countDocuments(query);

        const classes = await classesCollection
          .find(query)
          .skip(skip)
          .limit(limit)
          .sort({ createdAt: -1 })
          .toArray();

        const totalPages = Math.ceil(total / limit);

        res.send({
          classes,
          currentPage: page,
          totalPages,
        });
      } catch (error) {
        console.error("Error fetching paginated classes:", error);
        res.status(500).send({ message: "Failed to fetch classes" });
      }
    });

    // class status update(approve)
    app.patch("/classes/approve/:id",  async (req, res) => {
      const id = req.params.id;
      const newStatus = req.body.status; // expected: "accepted"

      try {
        const result = await classesCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { status: newStatus, updatedAt: new Date() } }
        );

        if (result.modifiedCount > 0) {
          res.send({ message: "Class status updated successfully" });
        } else {
          res
            .status(404)
            .send({ message: "Class not found or status unchanged" });
        }
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to update class status" });
      }
    });

    // class dlte API
    app.delete("/classes/:id", async (req, res) => {
      const id = req.params.id;

      try {
        const result = await classesCollection.deleteOne({
          _id: new ObjectId(id),
        });
        if (result.deletedCount > 0) {
          res.send({ message: "Class deleted successfully" });
        } else {
          res.status(404).send({ message: "Class not found" });
        }
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to delete class" });
      }
    });

    // class Teacher email fetch with pagination
    app.get("/classes/teacher",  async (req, res) => {
      const email = req.query.email;

      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 6;
      const skip = (page - 1) * limit;

      if (!email) return res.status(400).send({ message: "Email is required" });

      try {
        const query = { email };

        const total = await classesCollection.countDocuments(query);

        const classes = await classesCollection
          .find(query)
          .skip(skip)
          .limit(limit)
          .sort({ createdAt: -1 })
          .toArray();

        const totalPages = Math.ceil(total / limit);

        res.send({
          classes,
          currentPage: page,
          totalPages,
        });
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to fetch classes" });
      }
    });

    // update class

    app.patch("/classes/:id", async (req, res) => {
      const id = req.params.id;
      const updateData = req.body;

      try {
        const result = await classesCollection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { ...updateData, updatedAt: new Date() } }
        );

        if (result.modifiedCount > 0) {
          res.send({ message: "Class updated successfully" });
        } else {
          res
            .status(404)
            .send({ message: "Class not found or no changes made" });
        }
      } catch (error) {
        res.status(500).send({ message: "Failed to update class" });
      }
    });

    //class id to class details
    app.get("/classes/:id", async (req, res) => {
      const id = req.params.id;
      try {
        const classItem = await classesCollection.findOne({
          _id: new ObjectId(id),
        });
        if (!classItem) {
          return res.status(404).send({ message: "Class not found" });
        }
        res.send(classItem);
      } catch (error) {
        console.error("Error fetching class by id:", error);
        res.status(500).send({ message: "Failed to fetch class" });
      }
    });

    // class dlte  by teacer
    app.delete("/classes/:id",  async (req, res) => {
      const id = req.params.id;
      try {
        const result = await classesCollection.deleteOne({
          _id: new ObjectId(id),
        });
        if (result.deletedCount > 0) {
          res.send({ message: "Class deleted successfully" });
        } else {
          res.status(404).send({ message: "Class not found" });
        }
      } catch (error) {
        res.status(500).send({ message: "Failed to delete class" });
      }
    });

    //new assigmnet added
    app.post("/assignments", async (req, res) => {
      const assignment = req.body;

      if (
        !assignment.title ||
        !assignment.deadline ||
        !assignment.classId ||
        !assignment.image
      ) {
        return res.status(400).send({ message: "Missing required fields" });
      }

      assignment.createdAt = new Date();
      assignment.updatedAt = new Date();

      try {
        const result = await assignmentsCollection.insertOne(assignment);
        if (result.insertedId) {
          res.status(201).send({
            insertedId: result.insertedId,
            message: "Assignment added successfully",
          });
        } else {
          res.status(500).send({ message: "Failed to add assignment" });
        }
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error" });
      }
    });

    // class to assigment get
    app.get("/assignments",  async (req, res) => {
      const classId = req.query.classId;

      if (!classId) {
        return res
          .status(400)
          .send({ message: "classId query param is required" });
      }

      try {
        const assignments = await assignmentsCollection
          .find({ classId })
          .sort({ createdAt: -1 })
          .toArray();
        res.send(assignments);
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to fetch assignments" });
      }
    });

    // student enroll
    app.post("/enrollments", async (req, res) => {
      const { classId, studentEmail } = req.body;

      if (!classId || !studentEmail) {
        return res
          .status(400)
          .send({ message: "classId and studentEmail are required" });
      }

      try {
        // Check if already enrolled (classId as string)
        const existing = await enrollmentsCollection.findOne({
          classId,
          studentEmail,
        });

        if (existing) {
          return res.status(409).send({ message: "Already enrolled" });
        }

        // Insert enrollment record (classId as string)
        const result = await enrollmentsCollection.insertOne({
          classId,
          studentEmail,
          enrolledAt: new Date(),
        });

        res.status(201).send({
          message: "Enrolled successfully",
          insertedId: result.insertedId,
        });
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Enrollment failed" });
      }
    });

    // get enrollment
    app.get("/enrollments",  async (req, res) => {
      const studentEmail = req.query.studentEmail;

      if (!studentEmail) {
        return res
          .status(400)
          .send({ message: "studentEmail query param is required" });
      }

      try {
        const enrollments = await enrollmentsCollection
          .find({ studentEmail })
          .toArray();
        res.send(enrollments);
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to fetch enrollments" });
      }
    });

    // Enrollment count for a class (classId as string)
    app.get("/enrollments/count", async (req, res) => {
      const classId = req.query.classId;

      if (!classId) {
        return res.status(400).send({ message: "classId is required" });
      }

      try {
        const count = await enrollmentsCollection.countDocuments({ classId });
        res.send({ count });
      } catch (error) {
        console.error("Error getting enrollment count:", error);
        res.status(500).send({ message: "Failed to get enrollment count" });
      }
    });

    // Add this route in your backend server
    // app.get("/submissions/count", async (req, res) => {
    //   const classId = req.query.classId;

    //   if (!classId) {
    //     return res.status(400).send({ message: "classId is required" });
    //   }

    //   try {
    //     const count = await client
    //       .db("Borak")
    //       .collection("submissions")
    //       .countDocuments({ classId });

    //     res.send({ count });
    //   } catch (error) {
    //     console.error("Error getting submission count:", error);
    //     res.status(500).send({ message: "Failed to get submission count" });
    //   }
    // });

    // submiton count

    app.get("/submissions/count-by-assignment", async (req, res) => {
      const assignmentId = req.query.assignmentId;

      if (!assignmentId) {
        return res.status(400).send({ message: "assignmentId is required" });
      }

      try {
        const submissionsCollection = client
          .db("Borak")
          .collection("submissions");

        const count = await submissionsCollection.countDocuments({
          assignmentId: new ObjectId(assignmentId),
        });

        res.send({ count });
      } catch (error) {
        console.error("Error getting submission count by assignment:", error);
        res.status(500).send({ message: "Failed to get submission count" });
      }
    });

    //  Total enrollment count
    app.get("/enrollments/count-all", async (req, res) => {
      try {
        const count = await enrollmentsCollection.countDocuments();
        res.send({ count });
      } catch (err) {
        console.error("Failed to count enrollments", err);
        res.status(500).send({ message: "Failed to count enrollments" });
      }
    });


    // Total enrollment count route
    app.get("/enrollments/count-all",  async (req, res) => {
      try {
        const count = await enrollmentsCollection.countDocuments();
        res.send({ count });
      } catch (err) {
        console.error("Failed to count enrollments", err);
        res.status(500).send({ message: "Failed to count enrollments" });
      }
    });

    // POST teaching evaluation
    app.post("/teaching-evaluations", async (req, res) => {
      const evaluation = req.body;

      if (
        !evaluation.classId ||
        !evaluation.description ||
        !evaluation.rating
      ) {
        return res
          .status(400)
          .send({ message: "classId, description and rating are required" });
      }

      evaluation.createdAt = new Date();
      evaluation.updatedAt = new Date();

      try {
        const result = await teachingEvaluationsCollection.insertOne(
          evaluation
        );
        if (result.insertedId) {
          res.status(201).send({
            insertedId: result.insertedId,
            message: "Evaluation added successfully",
          });
        } else {
          res.status(500).send({ message: "Failed to add evaluation" });
        }
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Server error" });
      }
    });

    // Get all teaching evaluations
    app.get("/teaching-evaluations/all",  async (req, res) => {
      try {
        const evaluations = await teachingEvaluationsCollection
          .find({})
          .sort({ createdAt: -1 }) // নতুনগুলো আগে
          .toArray();
        res.send(evaluations);
      } catch (error) {
        console.error("Failed to fetch all evaluations:", error);
        res.status(500).send({ message: "Failed to fetch evaluations" });
      }
    });

    // GET teaching evaluations by classId (optional)
    app.get("/teaching-evaluations", async (req, res) => {
      const classId = req.query.classId;

      if (!classId) {
        return res
          .status(400)
          .send({ message: "classId query param is required" });
      }

      try {
        const evaluations = await teachingEvaluationsCollection
          .find({ classId })
          .toArray();
        res.send(evaluations);
      } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to fetch evaluations" });
      }
    });

    // assigmnt add
    app.post("/assignments/:id/submit", async (req, res) => {
      const assignmentId = req.params.id;
      const { submissionText } = req.body;

      if (!submissionText || submissionText.trim() === "") {
        return res.status(400).send({ message: "Submission text is required" });
      }

      try {
        const submissionsCollection = client
          .db("Borak")
          .collection("submissions");

        const newSubmission = {
          assignmentId: new ObjectId(assignmentId),
          submissionText,
          submittedAt: new Date(),
          // তুমি চাইলে studentEmail বা userId ও রাখতে পারো, যদি ক্লায়েন্ট থেকে পাঠাও
        };

        const result = await submissionsCollection.insertOne(newSubmission);

        if (result.insertedId) {
          res
            .status(201)
            .send({ message: "Assignment submitted successfully" });
        } else {
          res.status(500).send({ message: "Failed to submit assignment" });
        }
      } catch (error) {
        console.error("Submit assignment error:", error);
        res.status(500).send({ message: "Server error" });
      }
    });

    // event add to Admin
    app.post("/events", async (req, res) => {
      const newEvent = req.body;
      const result = await eventsCollection.insertOne(newEvent);
      res.send(result);
    });

    // GET all events
    app.get("/events", async (req, res) => {
      try {
        const result = await eventsCollection.find().toArray();
        res.send(result);
      } catch (err) {
        console.error("Error getting events:", err);
        res.status(500).send({ error: "Failed to fetch events" });
      }
    });

    //  Payment add
    app.post("/payments", async (req, res) => {
      const paymentInfo = req.body;
      if (!paymentInfo.transactionId || !paymentInfo.amount) {
        return res.status(400).send({ error: "Invalid payment data" });
      }
      try {
        const result = await paymentsCollection.insertOne(paymentInfo);
        res.send({ insertedId: result.insertedId });
      } catch (err) {
        console.error("Error saving payment:", err);
        res.status(500).send({ error: "Failed to save payment data" });
      }
    });

    // payment get
    app.get("/payments",  async (req, res) => {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 10;

      const skip = (page - 1) * limit;

      const payments = await paymentsCollection
        .find()
        .skip(skip)
        .limit(limit)
        .toArray();
      const totalPayments = await paymentsCollection.countDocuments();

      res.send({
        payments,
        totalPages: Math.ceil(totalPayments / limit),
      });
    });

    await client.db("admin").command({ ping: 1 });
    console.log("MongoDB connected successfully ping1!");
  } catch (error) {
    console.error(error);
  }
}

run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("Server is working successfully!");
});

app.listen(port, () => {
  console.log(`Server running on port: ${port}`);
});
