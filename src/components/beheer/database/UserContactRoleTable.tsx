import React, { useState, useEffect } from 'react';
import { type UserContactRoleStatus, type UserContactRoleParams, type UserContactRoleActions, type UserContactRoleResult } from "~/backend/services/database-service";
import { Button } from "~/components/common/Button";

const UserContactRoleTableComponent: React.FC = ({  }) => {
  const [loading, setLoading] = useState(false);
  const [errorState, setErrorState] = useState<string | undefined>(undefined);
  const [warningState, setWarningState] = useState<string | undefined>(undefined);

  const [userContactRoleStatus, setUserContactRoleStatus] = useState<UserContactRoleStatus | undefined>(undefined);
  const [updateCounter, setUpdateCounter] = useState<number>(0);

  const cacheEndpoint = '/api/protected/database/usercontactrole';

  useEffect(() => {

    const fetchTableStatus = async () => {
      setLoading(true);
      try {
        const response = await fetch(cacheEndpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              databaseParams: {
                action: 'status'
              }
            })
          })


          if (!response.ok) {
            throw new Error(`Error: ${response.statusText}`);
          }

          const json = await response.json();
          setUserContactRoleStatus(json.status);
          setErrorState("");
      } catch (error) {
        console.error(error);
          setErrorState("Cache action failed");
        } finally {
          setLoading(false);
      }
    };

    fetchTableStatus();
  }, [updateCounter]);

  const handleProcessTable = (action: UserContactRoleActions) => {
    const processTable = async () => {
      console.log(">>>>> process user contract table", action);
      const databaseParams: UserContactRoleParams = {action};

      setLoading(true);
      try {
        const response = await fetch(`${cacheEndpoint}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              databaseParams
            })
          })

          if (!response.ok) {
            console.error("Cache action response - error", response);
            throw new Error(`Error: ${response}`);
          }
          
          const result = await response.json() as UserContactRoleResult;
          if(result.success && result.status) {
            setUserContactRoleStatus(result.status);
            setErrorState("");
          } else {
            setErrorState("User contact table action failed");
            setUpdateCounter(updateCounter+1);
          }
      } catch (error) {
        console.error(error);
        setErrorState("User contact table action failed");
        setUpdateCounter(updateCounter+1);
      } finally {
        setLoading(false);
      }
    };

    if(action === 'clear' || 
       action === 'droptable' || 
       action === 'update') {
      if(prompt("Let op! Dit maakt alle handmatige wijzigingen in de Gebruiker/Organisatie Rechten tabel ongedaan. Weet je zeker dat je dit wilt doen?\n\nType 'wissen' om door te gaan.") !== 'wissen') {
        return;
      }
    }

    processTable();
  };

  const renderActions = () => {
    return (
      <div className="flex flex-row space-x-2">
        {userContactRoleStatus?.status==='available' ? (
          <>
            <Button onClick={() => handleProcessTable('update')} className="w-64">
              Tabel vullen
            </Button>
            <Button variant="danger" onClick={() => handleProcessTable('clear')} className="w-64">
              Tabel leegmaken
            </Button>
            <Button variant="danger" onClick={() => handleProcessTable('droptable')} className="w-64">
              Verwijder tabel
            </Button>
            <Button variant="secondary" onClick={() => handleProcessTable('checktable')} className="w-64">
              Controleer tabel
            </Button>
          </>
        ) : (
          <Button onClick={() => handleProcessTable('createtable')} className="w-64">
            Genereer tabel
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="bg-gray-200 border-2  border-gray-400 p-2 pl-4 rounded mb-2">
        <h2 className="text-xl font-semibold">Gebruiker/Organisatie Rechten Tabel</h2>
        <div className="mt-4">
            {userContactRoleStatus && userContactRoleStatus?.status==='available' && (
                <table className="table-auto">
                <tbody>
                    <tr>
                      <td className="font-semibold">Aantal records:</td>
                      {userContactRoleStatus.size && <td className="pl-2">{userContactRoleStatus.size}</td>}
                    </tr>
                </tbody>
                </table>
            )}
            {userContactRoleStatus && userContactRoleStatus?.status==='missing' && (
                <div>Gebruiker/Organisatie Rechten Tabel niet beschikbaar</div>
            )}
            {userContactRoleStatus && userContactRoleStatus?.status==='error' && (
                <div>Gebruiker/Organisatie Rechten Tabel fout</div>
            )}
            </div>
            <div className="mt-4">
            {/* Display error and warning messages */}
            {errorState && <div style={{ color: "red", fontWeight: "bold" }}>{errorState}</div>}
            {warningState && <div style={{ color: "orange", fontWeight: "bold" }}>{warningState}</div>}
            {loading && (
                <div className="spinner" style={{ margin: "auto" }}>
                <div className="loader"></div>
                </div>
            )}
            { !loading && renderActions() }
        </div>
    </div>
  );
};

export default UserContactRoleTableComponent;
