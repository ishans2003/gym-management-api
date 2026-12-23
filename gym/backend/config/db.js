//connect to db
import dns from "node:dns";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();

// mongodb+srv:// URIs need a DNS SRV lookup before connecting. Some home routers
// intermittently refuse or drop SRV queries (querySrv ECONNREFUSED / ETIMEOUT),
// so resolve through public DNS servers instead of the router.
dns.setServers(["1.1.1.1", "8.8.8.8"]);

const connectDB = async () => {
    try {
        await mongoose.connect(process.env.MONGODB_URI);
        console.log("MongoDB connected successfully");
    } catch (error) {
        console.error("Error connecting to MongoDB:", error);
        process.exit(1); // Exit process with failure
    }
};

export default connectDB;