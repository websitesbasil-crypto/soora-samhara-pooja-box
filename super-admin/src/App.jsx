import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { CategoryFilterProvider } from './context/CategoryFilterContext';
import AdminRoutes from './routes/AdminRoutes';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CategoryFilterProvider>
          <AdminRoutes />
        </CategoryFilterProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
