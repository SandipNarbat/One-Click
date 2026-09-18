import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from 'react';

import { companyAPI } from '../api/axios';

const CompanyContext = createContext(null);

export const CompanyProvider = ({ children }) => {
  const [company, setCompany] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadCompany = async () => {
    try {
      setLoading(true);

      const response = await companyAPI.get();

      const data = response?.data ?? response;

      setCompany(data);
    } catch (error) {
      console.error('Failed to load company:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateCompany = async (data) => {
    const response = await companyAPI.update(data);

    const updatedCompany = response?.data ?? response;

    setCompany(updatedCompany);

    return updatedCompany;
  };

  useEffect(() => {
    loadCompany();
  }, []);

  return (
    <CompanyContext.Provider
      value={{
        company,
        setCompany,
        updateCompany,
        loadCompany,
        loading,
      }}
    >
      {children}
    </CompanyContext.Provider>
  );
};

export const useCompany = () => {
  const context = useContext(CompanyContext);

  if (!context) {
    throw new Error(
      'useCompany must be used inside CompanyProvider'
    );
  }

  return context;
};