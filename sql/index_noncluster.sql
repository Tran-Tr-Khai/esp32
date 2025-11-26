use ESP32

EXEC sp_helpindex 'ws2_working_status';

CREATE CLUSTERED INDEX [CIX_ws2_working_status_Timestamp_Machine]
ON [dbo].[ws2_working_status] (
    timestamp ASC, 
    machine_id ASC
)
ON ps_WorkingStatus_ByMonth(timestamp); 
GO