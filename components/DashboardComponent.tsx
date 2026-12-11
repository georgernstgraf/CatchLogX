import React from "react";
import Sidebar from "./Sidebar";
import SqlQueryComponent from "./SqlQueryComponent";

const DashboardComponent = () => {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Sidebar />
      <SqlQueryComponent />
    </div>
  );
};

export default DashboardComponent;
