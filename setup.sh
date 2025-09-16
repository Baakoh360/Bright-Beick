#!/bin/bash

echo "========================================"
echo "Bright Benick Academy Setup"
echo "========================================"
echo

echo "Installing backend dependencies..."
cd backend
npm install
if [ $? -ne 0 ]; then
    echo "Error installing backend dependencies"
    exit 1
fi

echo
echo "Backend dependencies installed successfully!"
echo
echo "Please make sure you have:"
echo "1. Created a .env file in the backend directory"
echo "2. Set up your MongoDB Atlas connection"
echo "3. Set up your Cloudinary account"
echo
echo "To start the backend server, run:"
echo "cd backend"
echo "npm run dev"
echo
echo "To create the super admin user, run:"
echo "cd backend"
echo "node setup.js"
echo